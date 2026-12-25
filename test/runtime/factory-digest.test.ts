/**
 * The rules of a task do not change under it unnoticed (decisions 256 to 259,
 * roadmap E7). Every `ofs` call here opens its own runtime, so it builds the factory from its
 * files again, as a process that resumes a task after a gate does.
 */
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { factoryDigest } from "../../src/exec/factory-digest.js";
import { validateFactory } from "../../src/load/index.js";
import { ReadHome } from "../../src/runtime/read.js";
import { registerFactory } from "../../src/registry/registry.js";
import type { TasksResponse } from "../../src/ui/server/api-types.js";
import { startAppServer } from "../../src/app/server/server.js";
import { json, PAGE_ROOT } from "../ui/helpers.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  personEnv,
  taskIdFrom,
  useTemp,
  writeFactory,
  type CliRun,
  saysOf,
} from "./helpers.js";
import { readValue, tamper, Verification } from "./verify-helpers.js";

const temp = useTemp();

const OLD_PROMPT = "Report what was done.";
const NEW_PROMPT = "Report what was done, in one line.";

interface Waiting {
  home: string;
  dir: string;
  db: string;
  name: string;
  taskId: string;
  gateId: string;
  run: (
    args: string[],
    env?: NodeJS.ProcessEnv,
    interactive?: boolean,
  ) => Promise<CliRun>;
  /** The prompts of every `report` turn the fake agents were given. */
  reportPrompts: () => string[];
}

/** A factory with tasks waiting at their `ship` gate (one by default). */
async function waiting(prefix: string, tasks = 1): Promise<Waiting[]> {
  const home = temp(`${prefix}-home`);
  const name = `${prefix}-factory`;
  const dir = writeFactory(temp(prefix), { name, repositories: [] });
  const registered = await registerFactory(dir, {
    env: personEnv({ OFS_HOME: home }),
  });
  const drivers = fakeDrivers();
  const run = (args: string[], env?: NodeJS.ProcessEnv, interactive = true) =>
    cli(args, {
      home,
      cwd: home,
      driverFactory: drivers.factory,
      env: env ?? {},
      interactive,
    });
  const out: Waiting[] = [];
  for (let i = 0; i < tasks; i += 1) {
    const started = await run(["run", `change ${i}`, "--factory", name]);
    expect(started.code, started.err).toBe(0);
    out.push({
      home,
      dir,
      db: join(home, "factories", registered.factory.id, "state.db"),
      name,
      taskId: taskIdFrom(started.out),
      gateId: gateIdFrom(started.out),
      run,
      reportPrompts: () =>
        drivers
          .calls()
          .filter((c) => c.meta.stage === "report")
          .map((c) => c.prompt),
    });
  }
  return out;
}

function first<T>(list: readonly T[]): T {
  const [item] = list;
  if (item === undefined) throw new Error("the test needs an item");
  return item;
}

/** Edits the factory's files the way a person or an agent can while a task waits. */
function editPrompt(w: Waiting): void {
  const file = join(w.dir, "factory.yaml");
  writeFileSync(
    file,
    readFileSync(file, "utf8").replace(OLD_PROMPT, NEW_PROMPT),
  );
}

const count = (w: Waiting, type: string): number =>
  Number(
    readValue(
      w.db,
      `SELECT COUNT(*) FROM events WHERE task_id = '${w.taskId}' AND type = '${type}'`,
    ),
  );

const Shown = z.object({
  status: z.string(),
  factoryDigest: z.string().optional(),
  holds: z
    .array(
      z.object({
        kind: z.string(),
        message: z.string(),
        from: z.string().optional(),
        to: z.string().optional(),
      }),
    )
    .optional(),
});

const show = async (w: Waiting) =>
  parseJson(Shown, (await w.run(["show", w.taskId, "--json"])).out);

describe("a factory file edited while a task waits at a gate", () => {
  it("stops the task until a person accepts the change; then it runs under the new files", async () => {
    const w = first(await waiting("edited"));
    const before = await show(w);
    expect(before.factoryDigest).toMatch(/^[0-9a-f]{64}$/);
    editPrompt(w);

    const answered = await w.run(["answer", w.gateId, "approve"]);
    expect(answered.code).toBe(1);
    expect(answered.err).toContain(
      `task ${w.taskId}: the files of factory ${w.name} changed since the task started`,
    );
    expect(answered.err).toContain(`ofs accept ${w.taskId}`);
    expect(answered.err).toContain(`ofs accept --all --factory ${w.name}`);
    expect(answered.err).not.toContain("after fixing the cause");
    expect(answered.out).not.toContain("gate ship resumed");
    expect(count(w, "gate.resumed")).toBe(0);
    expect(count(w, "factory.changed")).toBe(1);

    // Asking again does not log the same change again.
    const again = await w.run(["resume", w.taskId]);
    expect(again.code).toBe(1);
    expect(count(w, "factory.changed")).toBe(1);

    const held = await show(w);
    expect(held.status).toBe("waiting_gate");
    expect(held.factoryDigest).toBe(before.factoryDigest);
    const [hold] = held.holds ?? [];
    expect(hold?.kind).toBe("factory-changed");
    expect(hold?.from).toBe(before.factoryDigest);
    expect(hold?.to).not.toBe(before.factoryDigest);
    const text = await w.run(["show", w.taskId]);
    expect(text.out).toContain(
      `  factory digest: ${before.factoryDigest?.slice(0, 12)}; a change to ${hold?.to?.slice(0, 12)} waits to be accepted (ofs accept ${w.taskId})`,
    );
    expect((await w.run(["tasks"])).out).toContain("  held: task ");
    const verified = parseJson(
      Verification,
      (await w.run(["verify", w.taskId, "--json"])).out,
    );
    expect(verified.differences).toEqual([]);

    const accepted = await w.run(["accept", w.taskId]);
    expect(accepted.code, accepted.err).toBe(0);
    expect(accepted.out).toContain(
      `task ${w.taskId} in ${w.name} runs under the factory's files as they are now`,
    );
    expect(accepted.out).toMatch(saysOf(w.taskId, "completed"));
    expect(count(w, "factory.accepted")).toBe(1);
    expect(
      readValue(
        w.db,
        `SELECT json_extract(body, '$.payload.by') || ' ' || json_extract(body, '$.payload.channel') || ' ' || json_extract(body, '$.payload.digest') FROM events WHERE task_id = '${w.taskId}' AND type = 'factory.accepted'`,
      ),
    ).toBe(`human cli ${hold?.to}`);
    const prompts = w.reportPrompts();
    expect(prompts.some((p) => p.includes(NEW_PROMPT))).toBe(true);
    const after = await show(w);
    expect(after.factoryDigest).toBe(hold?.to);
    expect(after.holds).toBeUndefined();
  });

  it("is accepted for every waiting task of the factory with --all, before any run found it", async () => {
    const tasks = await waiting("all", 2);
    const w = first(tasks);
    editPrompt(w);

    const accepted = await w.run(["accept", "--all", "--factory", w.name]);
    expect(accepted.code, accepted.err).toBe(0);
    expect(accepted.out).toContain(
      `2 tasks of ${w.name} now run under its files as they are`,
    );
    for (const t of tasks) {
      expect(accepted.out).toContain(`  ${t.taskId}  waiting_gate  `);
      const answered = await t.run(["answer", t.gateId, "approve"]);
      expect(answered.code, answered.err).toBe(0);
      expect(answered.out).toMatch(saysOf(t.taskId, "completed"));
      expect(count(t, "factory.changed")).toBe(0);
    }
    const none = await w.run(["accept", "--all", "--factory", w.name]);
    expect(none.out).toContain(`0 tasks of ${w.name} now run`);
  });

  it("is refused when there is nothing to accept, and outside a person's terminal", async () => {
    const w = first(await waiting("refused"));
    const nothing = await w.run(["accept", w.taskId]);
    expect(nothing.code).toBe(2);
    expect(nothing.err).toContain("there is nothing to accept");
    const both = await w.run(["accept", w.taskId, "--all"]);
    expect(both.code).toBe(2);
    expect(both.err).toContain("needs a task id or --all, not both");

    editPrompt(w);
    const agent = await w.run(["accept", w.taskId], {
      OFS_AGENT_SESSION: "t-other:implementer",
    });
    expect(agent.code).toBe(2);
    expect(agent.err).toContain("refusing to accept a factory change");
    const script = await w.run(["accept", w.taskId], {}, false);
    expect(script.code).toBe(2);
    expect(script.err).toContain(
      "standard input is not an interactive terminal",
    );
    expect(count(w, "factory.accepted")).toBe(0);

    // A person's own script says so, and the log records that no terminal was there.
    const own = await w.run(
      ["accept", w.taskId, "--no-run"],
      { OFS_HUMAN_NON_INTERACTIVE: "1" },
      false,
    );
    expect(own.code, own.err).toBe(0);
    expect(
      readValue(
        w.db,
        `SELECT json_extract(body, '$.payload.interactive') FROM events WHERE task_id = '${w.taskId}' AND type = 'factory.accepted'`,
      ),
    ).toBe("0");
  });
});

describe("an unchanged factory", () => {
  it("lets the task continue with no factory event", async () => {
    const w = first(await waiting("unchanged"));
    const answered = await w.run(["answer", w.gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toMatch(saysOf(w.taskId, "completed"));
    expect(
      Number(
        readValue(
          w.db,
          `SELECT COUNT(*) FROM events WHERE task_id = '${w.taskId}' AND type LIKE 'factory.%'`,
        ),
      ),
    ).toBe(0);
  });

  it("is continued by the runtime process, and a changed one is left waiting there", async () => {
    const [kept, changed] = await waiting("start", 2);
    if (kept === undefined || changed === undefined) throw new Error("2 tasks");
    expect(
      (await kept.run(["answer", kept.gateId, "approve", "--no-run"])).code,
    ).toBe(0);
    expect(
      (await changed.run(["answer", changed.gateId, "approve", "--no-run"]))
        .code,
    ).toBe(0);
    // The first task is accepted under the new files; the second still runs under the old ones.
    editPrompt(kept);
    expect((await kept.run(["accept", kept.taskId, "--no-run"])).code).toBe(0);

    const started = await kept.run(["start", "--drain"]);
    expect(started.out).toContain(`${kept.name} ${kept.taskId} completed`);
    expect(started.out).toContain(
      `task ${changed.taskId}: the files of factory ${changed.name} changed`,
    );
    expect(started.out).toContain("runner stopped: 2 runs, 0 with errors");
    expect(count(changed, "factory.changed")).toBe(1);
  });
});

describe("a task created before the digest existed", () => {
  it("continues, and the first process that touches it records the digest late", async () => {
    const w = first(await waiting("older"));
    // What an older version wrote: a task.created with no digest. The log refuses an update, so
    // the trigger is dropped for this one statement.
    tamper(w.db, [
      "DROP TRIGGER events_no_update",
      `UPDATE events SET body = json_remove(body, '$.payload.factoryDigest')
         WHERE task_id = '${w.taskId}' AND type = 'task.created'`,
    ]);
    const shown = await w.run(["show", w.taskId]);
    expect(shown.out).toContain("factory digest: none recorded yet");

    const answered = await w.run(["answer", w.gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toMatch(saysOf(w.taskId, "completed"));
    expect(count(w, "factory.digest_recorded")).toBe(1);
    expect(
      readValue(
        w.db,
        `SELECT json_extract(body, '$.payload.late') FROM events WHERE task_id = '${w.taskId}' AND type = 'factory.digest_recorded'`,
      ),
    ).toBe("1");
    expect((await show(w)).factoryDigest).toMatch(/^[0-9a-f]{64}$/);
    const log = await w.run(["log", w.taskId]);
    expect(log.out).toContain("recorded late");
  });
});

async function digestOf(dir: string): Promise<string> {
  const { effective, diagnostics } = await validateFactory(dir);
  if (!effective) throw new Error(JSON.stringify(diagnostics));
  return factoryDigest(effective);
}

describe("the digest", () => {
  it("is the same for the same files in another folder and for keys in another order", async () => {
    const dir = writeFactory(temp("keys"), { name: "keys", repositories: [] });
    const digest = await digestOf(dir);

    const copy = temp("keys-copy");
    cpSync(dir, copy, { recursive: true });
    expect(await digestOf(copy)).toBe(digest);

    const file = join(copy, "factory.yaml");
    const text = readFileSync(file, "utf8");
    // `workerDefaults` before `name`, and the keys of a stage in another order.
    const reordered = text
      .replace("name: keys\n", "")
      .replace(
        'schemaVersion: "0.2.0"\n',
        'schemaVersion: "0.2.0"\nworkerDefaults:\n  model: test-model\nname: keys\n',
      )
      .replace(
        /\nworkerDefaults:\n {2}model: test-model\nblueprint:/,
        "\nblueprint:",
      )
      .replace(
        "      worker: foreman\n      prompt: Report what was done.\n",
        "      prompt: Report what was done.\n      worker: foreman\n",
      );
    expect(reordered).not.toBe(text);
    writeFileSync(file, reordered);
    expect(await digestOf(copy)).toBe(digest);

    writeFileSync(file, reordered.replace(OLD_PROMPT, NEW_PROMPT));
    expect(await digestOf(copy)).not.toBe(digest);
  });
});

describe("the control room's API", () => {
  it("carries the task's digest and a change waiting to be accepted", async () => {
    const w = first(await waiting("api"));
    editPrompt(w);
    expect((await w.run(["resume", w.taskId])).code).toBe(0);
    expect(
      (await w.run(["answer", w.gateId, "approve", "--no-run"])).code,
    ).toBe(0);
    expect((await w.run(["resume", w.taskId])).code).toBe(1);

    const home = new ReadHome({ env: personEnv({ OFS_HOME: w.home }) });
    const server = await startAppServer({
      home,
      port: 0,
      webRoot: PAGE_ROOT,
      offsetMinutes: () => 0,
    });
    try {
      const list = await json<TasksResponse>(server.port, "/api/tasks");
      const row = list.tasks.find((t) => t.id === w.taskId);
      expect(row?.factoryDigest).toMatch(/^[0-9a-f]{64}$/);
      expect(row?.holds?.[0]?.kind).toBe("factory-changed");
      expect(row?.holds?.[0]?.message).toContain(`ofs accept ${w.taskId}`);
    } finally {
      await server.close();
      home.close();
    }
  });
});
