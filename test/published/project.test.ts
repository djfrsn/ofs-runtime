/**
 * The projection of a task's private events (docs/published-events.md): the cases a whole task of
 * `published.test.ts` does not reach, over private events written here with their own types, so a
 * change of a private shape fails this file's typecheck or its assertions.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import type { EventType, OfsEvent, PayloadMap } from "../../src/exec/events.js";
import type { Position } from "../../src/exec/position.js";
import {
  PUBLISHED_SCHEMAS,
  PUBLISHED,
  PUBLISHED_TYPES,
} from "../../src/published/events.js";
import { projectTask } from "../../src/published/project.js";
import { present } from "../runtime/helpers.js";

const FACTORY = { id: "demo-00000000", name: "demo" };
const TASK = { id: "t-aaaaaa" };

/** The event as the log gives it back, parsed from its text; `change` is what another runtime wrote. */
function stored(
  original: OfsEvent,
  change: { schemaVersion?: number; type?: string; time?: string },
): OfsEvent {
  return JSON.parse(JSON.stringify({ ...original, ...change }));
}

function event<T extends EventType>(
  seq: number,
  type: T,
  payload: PayloadMap[T],
): OfsEvent {
  const envelope = {
    schemaVersion: 1,
    id: `e-${seq}`,
    seq,
    time: "2026-12-22T09:00:00.000Z",
    factoryId: FACTORY.id,
    taskId: TASK.id,
    runId: `${TASK.id}/root`,
    stage: "implement",
  };
  return JSON.parse(JSON.stringify({ ...envelope, type, payload }));
}

const position: Position = { stack: [], phase: { kind: "done" } };

function created(payload: Partial<PayloadMap["task.created"]> = {}): OfsEvent {
  return event(1, "task.created", {
    request: "a private request",
    position,
    ...payload,
  });
}

describe("the name of a task", () => {
  const named = (payload: Partial<PayloadMap["task.created"]>) =>
    publishedOf(created(payload))[0]?.task;

  it("is published when it was given, and not when it is text of the request", () => {
    const given = { ...TASK, name: "Fix login" };
    expect(named({ name: "Fix login", nameFrom: "given" })).toEqual(given);
    // A log from before names were derived: every name in it was given.
    expect(named({ name: "Fix login" })).toEqual(given);
    expect(named({ name: "A private request", nameFrom: "derived" })).toEqual(
      TASK,
    );
  });
});

/** The published events without what every one of them carries. */
function publishedOf(...events: OfsEvent[]) {
  return projectTask(FACTORY, events).map(
    ({ event: { id: _id, version: _v, time: _t, factory: _f, ...rest } }) =>
      rest,
  );
}

const answer = (payload: Partial<PayloadMap["gate.answered"]>) =>
  event(3, "gate.answered", {
    gateId: "g-1",
    gate: "ship",
    by: "human",
    channel: "cli",
    ...payload,
  });

const opened = (answers?: string[]) => {
  const payload: PayloadMap["gate.opened"] = {
    gateId: "g-1",
    gate: "ship",
    mode: "completion",
    prompt: "a private prompt",
    expectedOutputs: "",
    presented: "",
  };
  if (answers !== undefined) payload.answers = answers;
  return event(2, "gate.opened", payload);
};

const deliverStarted = (seq: number) =>
  event(seq, "deliver.started", {
    visit: 1,
    attempt: 1,
    repository: "example/demo-app",
    remote: "origin",
    branch: "ofs/t-aaaaaa",
    base: "main",
  });

const pr = (seq: number, number: number) =>
  event(seq, "deliver.pull_request", {
    visit: 1,
    attempt: 1,
    action: "opened",
    url: `https://github.com/example/demo-app/pull/${number}`,
    number,
    base: "main",
    head: "ofs/t-aaaaaa",
    commit: "0".repeat(40),
    draft: false,
  });

describe("the projection", () => {
  it("says how a task was started, and nothing when the log does not", () => {
    const started = (payload: Partial<PayloadMap["task.created"]>) => {
      const [first] = publishedOf(created(payload));
      return first?.type === "task.created" ? first.started : undefined;
    };
    expect(started({})).toEqual({});
    expect(
      started({ actor: { kind: "agent", name: "agent", via: "mcp" } }),
    ).toEqual({ via: "mcp" });
    const trigger = { automation: "issues", key: "private-key" };
    expect(started({ trigger })).toEqual({ via: "poll", automation: "issues" });
  });

  it("publishes a pause, a stop and a resume, without the note and who gave them", () => {
    const by = { by: "human", channel: "cli", note: "private" };
    const running = { step: "turn", stage: "implement" };
    const task = TASK;
    expect(
      publishedOf(
        created(),
        event(2, "task.paused", { ...by, how: "pause", running }),
        event(3, "task.resumed", by),
        event(4, "task.paused", { ...by, how: "stop" }),
      ).slice(1),
    ).toEqual([
      { type: "task.paused", task, how: "pause" },
      { type: "task.resumed", task },
      { type: "task.paused", task, how: "stop" },
    ]);
  });

  it("publishes a resolved end as an event of its own, and the end after a retry", () => {
    const failed = event(2, "task.failed", { reason: "private", step: "work" });
    const resolved = event(3, "task.resolved", {
      note: "private",
      by: "human",
      channel: "cli",
    });
    const retried = event(4, "task.retried", {
      by: "human",
      channel: "cli",
      previousFailure: "private",
      position,
    });
    const cancelled = event(5, "task.cancelled", {
      reason: "private",
      by: "human",
      channel: "cli",
    });
    const all = publishedOf(created(), failed, resolved, retried, cancelled);
    const end = { type: "task.ended", task: TASK };
    expect(all.slice(1)).toEqual([
      { ...end, outcome: "failed", resolved: false },
      { ...end, outcome: "failed", resolved: true },
      { ...end, outcome: "cancelled", resolved: false },
    ]);
  });

  it("counts the revisions of each pull request apart", () => {
    const all = publishedOf(
      created(),
      deliverStarted(2),
      pr(3, 7),
      pr(4, 8),
      pr(5, 7),
    );
    expect(
      all.flatMap((e) => (e.type === "task.delivered" ? [e.delivery] : [])),
    ).toEqual([
      { id: "task.delivered/1/e-3", revision: 1 },
      { id: "task.delivered/1/e-4", revision: 1 },
      { id: "task.delivered/1/e-3", revision: 2 },
    ]);
  });

  it("publishes a choice only when the gate declares it", () => {
    const choiceOf = (gate: OfsEvent) => {
      const all = publishedOf(
        created(),
        gate,
        answer({ choice: "approve", text: "private words" }),
      );
      const last = all.at(-1);
      expect(JSON.stringify(all)).not.toContain("private");
      // Experimental: the gate that opened, without its prompt and what was presented.
      expect(all[1]).toEqual({
        type: "gate.opened",
        task: TASK,
        gate: "ship",
        stage: "implement",
      });
      return last?.type === "gate.answered" ? last.choice : "no event";
    };
    expect(choiceOf(opened(["approve", "reject"]))).toBe("approve");
    expect(choiceOf(opened())).toBeUndefined();
  });

  it("publishes nothing for an opening without a stage, and still reads its answers", () => {
    const { stage: _stage, ...bare } = opened(["approve"]);
    const all = publishedOf(created(), bare, answer({ choice: "approve" }));
    expect(all.map((e) => e.type)).toEqual(["task.created", "gate.answered"]);
    expect(all.at(-1)).toMatchObject({ choice: "approve" });
  });

  it("names who answered from an old log too, and invents no name", () => {
    const by = (payload: Partial<PayloadMap["gate.answered"]>) => {
      const last = publishedOf(created(), opened(), answer(payload)).at(-1);
      return last?.type === "gate.answered" ? last.answeredBy : undefined;
    };
    expect(by({})).toEqual({ kind: "person" });
    expect(by({ by: "alex" })).toEqual({ kind: "person", name: "alex" });
    expect(by({ by: "delegate" })).toEqual({ kind: "delegate" });
    expect(by({ by: "delegate", delegate: "bot" })).toEqual({
      kind: "delegate",
      name: "bot",
    });
  });

  it("passes over a type it does not know, also one a newer runtime wrote", () => {
    const type = "deploy.announced";
    expect(
      publishedOf(
        created(),
        stored(answer({}), { type }),
        stored(answer({}), { type, schemaVersion: 2 }),
      ),
    ).toHaveLength(1);
  });

  it("refuses, naming the event, what it should publish and cannot", () => {
    const newer = stored(created(), { schemaVersion: 2 });
    expect(() => publishedOf(newer)).toThrow(
      /event e-1 \(task\.created, number 1 of the log\) of task t-aaaaaa cannot be published: a newer runtime wrote it/,
    );
    expect(() => publishedOf(answer({}))).toThrow(
      /the log does not hold the task's creation/,
    );
    const damaged = stored(created(), { time: "yesterday" });
    expect(() => publishedOf(damaged)).toThrow(/cannot be published: time: /);
  });
});

describe("the projection for a caller that passes over what cannot be published", () => {
  it("goes on after it, and gives no later event a value from before it", () => {
    const newer = (original: OfsEvent) =>
      stored(original, { schemaVersion: 2 });
    const passed: string[] = [];
    const all = projectTask(
      FACTORY,
      [
        created(),
        deliverStarted(2),
        pr(3, 7),
        newer(deliverStarted(4)),
        pr(5, 8),
        deliverStarted(6),
        pr(7, 9),
        event(8, "task.failed", { reason: "private", step: "work" }),
        newer(event(9, "task.completed", { result: null })),
        event(10, "task.resolved", {
          note: "private",
          by: "human",
          channel: "cli",
        }),
      ],
      ({ event: { seq }, why }) => passed.push(`${seq}: ${why}`),
    );
    expect(all.map(({ source }) => source.seq)).toEqual([1, 3, 7, 8]);
    const byNewer = "a newer runtime wrote it; upgrade ofs-runtime to read it";
    expect(passed).toEqual([
      `4: ${byNewer}`,
      "5: the log does not hold the delivery's start",
      `9: ${byNewer}`,
      "10: the log does not hold the end that was resolved",
    ]);
  });
});

/** `a.b` for each field of an object's JSON Schema, with whether it is optional. */
function fieldsOf(
  schema: z.core.JSONSchema.BaseSchema,
  prefix = "",
): Array<[string, boolean]> {
  return Object.entries(schema.properties ?? {}).flatMap(
    ([name, field]): Array<[string, boolean]> =>
      field !== true && field !== false && field.properties !== undefined
        ? fieldsOf(field, `${prefix}${name}.`)
        : [[`${prefix}${name}`, schema.required?.includes(name) !== true]],
  );
}

describe("docs/published-events.md", () => {
  const doc = readFileSync(
    new URL("../../docs/published-events.md", import.meta.url),
    "utf8",
  );
  /** The fields a section's table lists, with whether it calls them optional. */
  const documented = (heading: string) => {
    const section = doc.split(/^## /m).find((s) => s.startsWith(heading));
    const rows = present(section, `the section ${heading}`).matchAll(
      /^\| `([\w.]+)` \| (Optional\.)?/gm,
    );
    return [...rows].map(
      ([, name, optional]) => [name, optional !== undefined] as const,
    );
  };

  it("describes every type, version and field of the schemas, and no other", () => {
    const common = documented("Every event\n");
    const schemas = PUBLISHED_SCHEMAS.map((schema) => z.toJSONSchema(schema));
    expect(schemas).toHaveLength(PUBLISHED_TYPES.length);
    for (const [i, type] of PUBLISHED_TYPES.entries()) {
      const schema = present(schemas[i], `the schema of ${type}`);
      const { version, stability } = PUBLISHED[type];
      expect(schema.properties).toMatchObject({
        type: { const: type },
        version: { const: version },
      });
      // An experimental type says so in its heading, and is version 0; a stable one is neither.
      expect(stability === "experimental").toBe(version === 0);
      const marked = stability === "experimental" ? " (experimental)" : "";
      const own = documented(`\`${type}\`, version ${version}${marked}\n`);
      expect(
        Object.fromEntries([...common, ...own]),
        `the fields of ${type}`,
      ).toEqual(Object.fromEntries(fieldsOf(schema)));
    }
    const headings = [...doc.matchAll(/^## `([\w.]+)`, version/gm)];
    expect(headings.map((m) => m[1])).toEqual(PUBLISHED_TYPES);
    expect(Object.keys(PUBLISHED)).toEqual(PUBLISHED_TYPES);
    expect(doc).toContain("## Compatibility");
  });
});

it("the executor imports nothing of src/published", () => {
  const exec = fileURLToPath(new URL("../../src/exec", import.meta.url));
  const files = readdirSync(exec, { recursive: true, encoding: "utf8" }).filter(
    (name) => name.endsWith(".ts"),
  );
  expect(files).toContain("executor.ts");
  for (const name of files)
    expect(readFileSync(join(exec, name), "utf8"), name).not.toMatch(
      /from\s+['"][^'"]*\/published\//,
    );
});
