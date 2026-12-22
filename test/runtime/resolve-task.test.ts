/**
 * `ofs resolve <task>`: a person marks a failed or cancelled task as finished by hand
 * (decision 335). What is checked here: every usage error, the event, each reader, a
 * commit that resolves and one that does not, resolving twice, a retry after a resolution, the
 * human-channel refusals, and `ofs verify`.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import { rebuildTaskState } from "../../src/exec/rebuild.js";
import type { TaskResolution } from "../../src/exec/resolution.js";
import { agentTask } from "../../src/mcp/records.js";
import { registerFactory } from "../../src/registry/registry.js";
import { getTask, listTasks } from "../../src/runtime/api.js";
import { openReadHome, readTaskLog } from "../../src/runtime/read.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import {
  cli,
  fakeDrivers,
  gitIn,
  makeRepo,
  parseJson,
  personEnv,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
  type CliRun,
} from "./helpers.js";
import { tamper, Verification } from "./verify-helpers.js";

const temp = useTemp();

/** The `resolved` object every `--json` reader carries. */
const Resolved = z.looseObject({
  note: z.string(),
  by: z.string(),
  at: z.string(),
  commit: z.string().optional(),
  repo: z.string().optional(),
});
const ShownTask = z.looseObject({
  id: z.string(),
  status: z.string(),
  resolved: Resolved.optional(),
});
const LogLine = z.looseObject({
  type: z.string(),
  payload: z.looseObject({}),
});

interface Scratch {
  home: string;
  db: string;
  factory: string;
  /** The task a case acts on; a case may put another task of the same home here. */
  taskId: string;
  /** The user's checkout, for a factory that declares a repository. */
  checkout?: string;
  run: (args: string[]) => Promise<CliRun>;
}

/** A failing agent: `implement` writes nothing, so its check fails every attempt. */
const failing = () =>
  fakeDrivers(
    sampleRules([
      {
        kind: "stage",
        stage: "implement",
        reply: reply.done({ summary: "nothing" }),
      },
    ]),
  );

/**
 * A scratch home with one factory and one **failed** task. With `repository`, the factory drives
 * a real git checkout, so the task has a worktree the commit of a resolution can be found in.
 */
async function failedTask(
  prefix: string,
  options: { repository?: boolean } = {},
): Promise<Scratch> {
  const home = temp(`${prefix}-home`);
  const env = personEnv({ OFS_HOME: home });
  const name = `${prefix}-factory`;
  const repositories = options.repository
    ? [{ owner: "acme-test", name: prefix }]
    : [];
  const checkout = options.repository
    ? makeRepo(
        join(temp(`${prefix}-repo`), prefix),
        `git@github.com:acme-test/${prefix}.git`,
      )
    : undefined;
  const registerOptions: Parameters<typeof registerFactory>[1] = { env };
  if (checkout !== undefined)
    registerOptions.checkouts = { [`acme-test/${prefix}`]: checkout };
  const registered = await registerFactory(
    writeFactory(temp(prefix), { name, repositories }),
    registerOptions,
  );
  const drivers = failing();
  const run = (args: string[]) =>
    cli(args, { home, cwd: home, driverFactory: drivers.factory });
  const started = await run(["run", "make a change", "--factory", name]);
  expect(started.code, started.err).toBe(1);
  const scratch: Scratch = {
    home,
    db: join(home, "factories", registered.factory.id, "state.db"),
    factory: name,
    taskId: taskIdFrom(started.out),
    run,
  };
  if (checkout !== undefined) scratch.checkout = checkout;
  return scratch;
}

/** The task's events, as `ofs log --json` prints them. */
async function events(s: Scratch): Promise<Array<z.output<typeof LogLine>>> {
  const out = await s.run(["log", s.taskId, "--json"]);
  return out.out
    .trim()
    .split("\n")
    .map((line) => parseJson(LogLine, line));
}

/** The resolution the task's events alone lead to (the rule of `src/exec/resolution.ts`). */
function resolvedInLog(s: Scratch): TaskResolution | undefined {
  const home = openReadHome({ env: personEnv({ OFS_HOME: s.home }) });
  try {
    return rebuildTaskState(readTaskLog(home, s.taskId).events).resolved;
  } finally {
    home.close();
  }
}

describe("ofs resolve <task>", () => {
  it("records one event, changes nothing else, and every reader shows it", async () => {
    const s = await failedTask("mark");
    const resolved = await s.run([
      "resolve",
      s.taskId,
      "--note",
      "finished and merged by hand",
    ]);
    expect(resolved.code, resolved.err).toBe(0);
    expect(resolved.out).toContain(
      `task ${s.taskId} in mark-factory is failed and marked resolved`,
    );
    expect(resolved.out).toContain("resolved: finished and merged by hand");
    expect(resolved.out).toContain("(by human at ");

    // The event, and nothing else of the task rewritten.
    const log = await events(s);
    const resolvedEvents = log.filter((e) => e.type === "task.resolved");
    expect(resolvedEvents).toHaveLength(1);
    expect(resolvedEvents[0]?.payload).toEqual({
      note: "finished and merged by hand",
      by: "human",
      channel: "cli",
      interactive: true,
      actor: { kind: "person", name: expect.any(String), via: "cli" },
    });
    expect(log.filter((e) => e.type === "task.failed")).toHaveLength(1);
    expect(log.at(-1)?.type).toBe("task.resolved");
    expect((await s.run(["log", s.taskId])).out).toContain(
      'task resolved by human via cli: "finished and merged by hand"',
    );

    // The status is untouched, in the text and in the JSON of both readers.
    const tasks = await s.run(["tasks", "--factory", s.factory]);
    // The ticket column sits between the id and the status, empty for a task without a key.
    expect(tasks.out).toMatch(new RegExp(`${s.taskId} +failed \\(resolved\\)`));
    const shown = await s.run(["show", s.taskId]);
    expect(shown.out).toContain("status: failed");
    expect(shown.out).toContain("  resolved: finished and merged by hand (by");
    const detail = parseJson(
      ShownTask,
      (await s.run(["show", s.taskId, "--json"])).out,
    );
    expect(detail.status).toBe("failed");
    expect(detail.resolved).toMatchObject({
      note: "finished and merged by hand",
      by: "human",
    });
    expect(detail.resolved?.commit).toBeUndefined();
    const listed = parseJson(
      z.array(ShownTask),
      (await s.run(["tasks", "--factory", s.factory, "--json"])).out,
    );
    expect(listed[0]?.resolved?.note).toBe("finished and merged by hand");

    // The MCP task record carries the same object.
    const runtime = openRuntime({ env: personEnv({ OFS_HOME: s.home }) });
    try {
      const record = agentTask(getTask(runtime, s.taskId));
      expect(record.status).toBe("failed");
      expect(record.resolved?.note).toBe("finished and merged by hand");
      expect(listTasks(runtime)[0]?.resolved?.by).toBe("human");
    } finally {
      await runtime.close();
    }
  });

  it("resolves a cancelled task and keeps it cancelled", async () => {
    const s = await failedTask("cancelled");
    // A task that is still at its gate, then cancelled: `ofs cancel` refuses a finished one.
    const waiting = await cli(["run", "second", "--factory", s.factory], {
      home: s.home,
      driverFactory: fakeDrivers().factory,
    });
    expect(waiting.code, waiting.err).toBe(0);
    s.taskId = taskIdFrom(waiting.out);
    expect((await s.run(["cancel", s.taskId])).code).toBe(0);
    const resolved = await s.run([
      "resolve",
      s.taskId,
      "--note",
      "dropped on purpose; the work is on main",
    ]);
    expect(resolved.code, resolved.err).toBe(0);
    expect((await s.run(["tasks", "--factory", s.factory])).out).toMatch(
      new RegExp(`${s.taskId} +cancelled \\(resolved\\)`),
    );
  });
});

describe("ofs resolve <task>: what it refuses", () => {
  it("refuses every wrong use: the status, an empty note, an unknown id", async () => {
    const s = await failedTask("refuse");

    // No note at all, and a note of spaces only.
    const bare = await s.run(["resolve", s.taskId]);
    expect(bare.code).toBe(2);
    expect(bare.err).toContain("--note is required and may not be empty");
    const blank = await s.run(["resolve", s.taskId, "--note", "   "]);
    expect(blank.code).toBe(2);
    expect(blank.err).toContain("--note is required and may not be empty");
    expect(await events(s)).not.toContainEqual(
      expect.objectContaining({ type: "task.resolved" }),
    );

    // A task that has not finished: the error says which status it has.
    const waiting = await cli(["run", "second", "--factory", s.factory], {
      home: s.home,
      driverFactory: fakeDrivers().factory,
    });
    expect(waiting.code).toBe(0);
    const atGate = taskIdFrom(waiting.out);
    const open = await s.run(["resolve", atGate, "--note", "done"]);
    expect(open.code).toBe(2);
    expect(open.err).toContain(
      `only a failed or cancelled task can be resolved (task ${atGate} is waiting_gate)`,
    );

    // An unknown id, and a word that is neither an id nor a key: with `--note`, which only a
    // task takes, both are read as a task and refused as one (decisions 336, 403).
    const unknown = await s.run(["resolve", "t-zzzzzz", "--note", "done"]);
    expect(unknown.code).toBe(2);
    expect(unknown.err).toContain("no task t-zzzzzz in any registered factory");
    const notAnId = await s.run(["resolve", "nonsense", "--note", "done"]);
    expect(notAnId.code).toBe(2);
    expect(notAnId.err).toContain("is not a task id");
    expect(notAnId.err).toContain("ticket key");
    // Without `--note` the same word is a factory folder, as it has always been.
    const asFolder = await s.run(["resolve", "nonsense"]);
    expect(asFolder.code).toBe(1);
    expect(asFolder.out).toContain("layout/missing-factory");
  });
});

describe("ofs resolve <task>: the commit", () => {
  it("stores the full id of a commit of the task's repository and refuses one that is nowhere", async () => {
    const s = await failedTask("commit", { repository: true });
    const checkout = present(s.checkout, "the checkout");
    // What a person does by hand: finish the work and commit it in their own checkout.
    gitIn(checkout, "commit", "-q", "--allow-empty", "-m", "finished by hand");
    const full = gitIn(checkout, "rev-parse", "HEAD");

    const nowhere = await s.run([
      "resolve",
      s.taskId,
      "--commit",
      "dead1234",
      "--note",
      "done",
    ]);
    expect(nowhere.code).toBe(2);
    expect(nowhere.err).toContain(
      `commit dead1234 is in none of the repositories of task ${s.taskId}`,
    );
    expect(nowhere.err).toContain(`acme-test/commit`);
    const malformed = await s.run([
      "resolve",
      s.taskId,
      "--commit",
      "HEAD~1",
      "--note",
      "done",
    ]);
    expect(malformed.code).toBe(2);
    expect(malformed.err).toContain('--commit "HEAD~1" is not a commit id');
    expect(await events(s)).not.toContainEqual(
      expect.objectContaining({ type: "task.resolved" }),
    );

    // An abbreviated id is stored as the full one, with the repository as the log names it.
    const resolved = await s.run([
      "resolve",
      s.taskId,
      "--commit",
      full.slice(0, 8),
      "--note",
      "merged by hand",
    ]);
    expect(resolved.code, resolved.err).toBe(0);
    expect(resolved.out).toContain(`commit ${full} in acme-test/commit`);
    const payload = (await events(s)).find(
      (e) => e.type === "task.resolved",
    )?.payload;
    expect(payload).toMatchObject({ commit: full, repo: "acme-test/commit" });
  });

  it("still finds the commit after ofs clean removed the task's worktree", async () => {
    const s = await failedTask("cleaned", { repository: true });
    const checkout = present(s.checkout, "the checkout");
    gitIn(checkout, "commit", "-q", "--allow-empty", "-m", "finished by hand");
    const full = gitIn(checkout, "rev-parse", "HEAD");
    const cleaned = await s.run(["clean", s.taskId, "--force"]);
    expect(cleaned.code, cleaned.err).toBe(0);

    // The folder the log records is gone; the checkout this machine maps holds the same objects.
    const resolved = await s.run([
      "resolve",
      s.taskId,
      "--commit",
      full,
      "--note",
      "merged by hand",
    ]);
    expect(resolved.code, resolved.err).toBe(0);
    expect(resolved.out).toContain(`commit ${full} in acme-test/cleaned`);
  });

  it("says so when the task's log records no repository to look in", async () => {
    const s = await failedTask("no-repo");
    const refused = await s.run([
      "resolve",
      s.taskId,
      "--commit",
      "abcdef12",
      "--note",
      "done",
    ]);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain(
      `task ${s.taskId} has no repository to look for a commit in`,
    );
    expect(refused.err).toContain("Resolve it with --note alone");
  });
});

describe("ofs resolve <task>: twice, and after a retry", () => {
  it("appends another event each time, and a retry ends the resolution", async () => {
    const s = await failedTask("again");
    expect((await s.run(["resolve", s.taskId, "--note", "first"])).code).toBe(
      0,
    );
    expect((await s.run(["resolve", s.taskId, "--note", "second"])).code).toBe(
      0,
    );
    expect(
      (await events(s)).filter((e) => e.type === "task.resolved"),
    ).toHaveLength(2);
    // The last one is what is shown.
    expect((await s.run(["show", s.taskId])).out).toContain(
      "resolved: second (by",
    );
    expect(resolvedInLog(s)).toMatchObject({ note: "second" });

    // A retry works as it always has, and from then on the task is not resolved: the
    // resolution was of the end the task had reached. Both events stay in the log.
    const retried = await s.run(["retry", s.taskId, "--no-run"]);
    expect(retried.code, retried.err).toBe(0);
    expect((await s.run(["show", s.taskId])).out).not.toContain("resolved:");
    expect((await s.run(["tasks", "--factory", s.factory])).out).not.toContain(
      "(resolved)",
    );
    expect(
      parseJson(ShownTask, (await s.run(["show", s.taskId, "--json"])).out)
        .resolved,
    ).toBeUndefined();
    expect(resolvedInLog(s)).toBeUndefined();
    expect(
      (await events(s)).filter((e) => e.type === "task.resolved"),
    ).toHaveLength(2);
    expect((await s.run(["verify", s.taskId])).code).toBe(0);

    // Resolving again after the retry is a usage error until the task ends again.
    const queued = await s.run(["resolve", s.taskId, "--note", "third"]);
    expect(queued.code).toBe(2);
    expect(queued.err).toContain("is queued");
  });
});

describe("ofs resolve <task>: the human channel", () => {
  it("refuses outside the human channel", async () => {
    const s = await failedTask("human");
    const args = ["resolve", s.taskId, "--note", "done"];
    for (const [name, env] of [
      ["OFS_AGENT_SESSION", { OFS_AGENT_SESSION: "1" }],
      ["CLAUDECODE", { CLAUDECODE: "1" }],
    ] as const) {
      const refused = await cli(args, { home: s.home, env });
      expect(refused.code, name).toBe(2);
      expect(refused.err).toContain("refusing to resolve a task");
      expect(refused.err).toContain("run the command in your own terminal");
    }
    const scripted = await cli(args, { home: s.home, interactive: false });
    expect(scripted.code).toBe(2);
    expect(scripted.err).toContain(
      "standard input is not an interactive terminal",
    );
    expect(await events(s)).not.toContainEqual(
      expect.objectContaining({ type: "task.resolved" }),
    );

    // A person's own script may still do it, and the event says it was not interactive.
    const allowed = await cli(args, {
      home: s.home,
      interactive: false,
      env: { OFS_HUMAN_NON_INTERACTIVE: "1" },
    });
    expect(allowed.code, allowed.err).toBe(0);
    expect(
      (await events(s)).find((e) => e.type === "task.resolved")?.payload,
    ).toMatchObject({ interactive: false });
  });
});

describe("ofs resolve <task>: ofs verify", () => {
  it("verifies clean, and a resolved row the log does not hold is a difference", async () => {
    const s = await failedTask("verify");
    expect((await s.run(["resolve", s.taskId, "--note", "by hand"])).code).toBe(
      0,
    );
    const clean = await s.run(["verify", s.taskId]);
    expect(clean.code, clean.out).toBe(0);

    // The row says a resolution the log never recorded.
    const other = await failedTask("verify-row");
    tamper(other.db, [
      `UPDATE tasks SET resolved = '{"note":"invented","by":"someone","at":"2026-03-08T11:00:00.000Z"}'
         WHERE id = '${other.taskId}'`,
    ]);
    const differs = await other.run(["verify", other.taskId]);
    expect(differs.code).toBe(1);
    expect(differs.out).toContain("[task-resolved]");
    expect(differs.out).toContain(
      "the resolution a person recorded for the task",
    );
    expect(differs.out).toContain("the log leads to nothing");
    const [difference] = parseJson(
      Verification,
      (await other.run(["verify", other.taskId, "--json"])).out,
    ).differences;
    expect(difference?.kind).toBe("task-resolved");
    // The note itself is never printed: a text is reported by length and digest.
    expect(differs.out).not.toContain("invented");
    expect(difference?.digests?.table?.bytes).toBeGreaterThan(0);

    // And the other way round: a row emptied after a real resolution.
    tamper(s.db, [`UPDATE tasks SET resolved = NULL WHERE id = '${s.taskId}'`]);
    const emptied = await s.run(["verify", s.taskId]);
    expect(emptied.code).toBe(1);
    expect(emptied.out).toContain("[task-resolved]");
    expect(emptied.out).toContain("the table holds nothing");
    expect(emptied.out).toMatch(
      /the event that matters: seq \d+ task\.resolved \(e-/,
    );
  });
});
