/**
 * A task's ticket key, shown wherever the task is and used to name it (decisions D-key-1 to
 * D-key-3): the key in every reader (`ofs tasks`, `ofs show`, `ofs log`, `ofs inbox`, the MCP
 * record), `ofs tasks --ticket`, a command naming a task by its key, a key several tasks carry,
 * a key shaped like a task id, and `ofs verify` clean.
 *
 * The task's branch is in `ticket-branch.test.ts`.
 */
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { reply } from "../../src/exec/fake-agent.js";
import { agentTask } from "../../src/mcp/records.js";
import { registerFactory } from "../../src/registry/registry.js";
import { listTasks } from "../../src/runtime/api.js";
import { openReadHome } from "../../src/runtime/read.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  parseJson,
  personEnv,
  present,
  sampleRules,
  taskIdFrom,
  useTemp,
  writeFactory,
  type CliRun,
} from "./helpers.js";
import { Verification } from "./verify-helpers.js";

const temp = useTemp();

const ListedTask = z.looseObject({
  id: z.string(),
  ticket: z.string().optional(),
});
const ShownTask = z.looseObject({
  id: z.string(),
  ticket: z.string().optional(),
});
/** One line of `ofs log --json`: the event as stored. */
const LogLine = z.looseObject({
  type: z.string(),
  payload: z.looseObject({}),
});
const OpenGate = z.looseObject({
  id: z.string(),
  taskId: z.string(),
  ticket: z.string().optional(),
});
/** `ofs improve --report --json`: the signals it counted, the task it is of, and its patterns. */
const Report = z.looseObject({
  task: z.string().optional(),
  signals: z.number(),
  excluded: z.looseObject({ otherTasks: z.number() }),
  patterns: z.array(z.looseObject({ id: z.string(), candidate: z.boolean() })),
});
/** How a run ended, as `ofs resume --json` prints it (`RunSummary`). */
const Outcome = z.looseObject({
  taskId: z.string(),
  ticket: z.string().optional(),
  status: z.string(),
});

/** The key the owner names a slice of the plan by. */
const KEY = "0.2.5-2";

interface Scratch {
  home: string;
  factory: string;
  run: (args: string[]) => Promise<CliRun>;
}

/** A home with one registered factory whose tasks wait at the `ship` gate. */
async function scratch(prefix: string): Promise<Scratch> {
  const home = temp(`${prefix}-home`);
  const name = `${prefix}-factory`;
  await registerFactory(
    writeFactory(temp(prefix), { name, repositories: [] }),
    { env: personEnv({ OFS_HOME: home }) },
  );
  const drivers = fakeDrivers(sampleRules());
  return {
    home,
    factory: name,
    run: (args) =>
      cli(args, { home, cwd: home, driverFactory: drivers.factory }),
  };
}

/** Starts a task with `--ticket key` (or without one) and returns its id. */
async function start(
  s: Scratch,
  request: string,
  key?: string,
): Promise<string> {
  const args = ["run", request, "--factory", s.factory];
  if (key !== undefined) args.push("--ticket", key);
  const run = await s.run(args);
  expect(run.code, run.err).toBe(0);
  return taskIdFrom(run.out);
}

describe("the key in every reader", () => {
  it("is a column of ofs tasks, a line of ofs show, the header of ofs log and the inbox line", async () => {
    const s = await scratch("shown");
    const withKey = await start(s, "the slice", KEY);
    const without = await start(s, "no slice of its own");

    // `ofs tasks`: its own column, between the id and the status, empty for a task with no key.
    const listed = await s.run(["tasks", "--factory", s.factory]);
    expect(listed.code, listed.err).toBe(0);
    expect(listed.out).toContain(`${withKey}  ${KEY}`);
    expect(listed.out).toMatch(new RegExp(`${without} +waiting_gate`));
    expect(listed.out).not.toContain(`${without}  ${KEY}`);

    // `--json` carries it as `ticket`, and leaves it out for a task without one.
    const rows = parseJson(
      z.array(ListedTask),
      (await s.run(["tasks", "--factory", s.factory, "--json"])).out,
    );
    expect(rows.find((t) => t.id === withKey)?.ticket).toBe(KEY);
    expect(rows.find((t) => t.id === without)?.ticket).toBeUndefined();

    // `ofs show`: a line of its own, and the field in `--json`.
    const shown = await s.run(["show", withKey]);
    expect(shown.out).toContain(`  ticket: ${KEY}\n`);
    expect((await s.run(["show", without])).out).not.toContain("  ticket:");
    expect(
      parseJson(ShownTask, (await s.run(["show", withKey, "--json"])).out)
        .ticket,
    ).toBe(KEY);

    // `ofs log`: a header naming the task, the factory and the key.
    const log = await s.run(["log", withKey]);
    expect(log.out.split("\n")[0]).toBe(
      `task ${withKey} in ${s.factory} (ticket ${KEY})`,
    );
    expect((await s.run(["log", without])).out.split("\n")[0]).toBe(
      `task ${without} in ${s.factory}`,
    );
    // `--json` stays the events exactly as stored: no header, and the key is in `task.created`.
    const jsonl = (await s.run(["log", withKey, "--json"])).out
      .trim()
      .split("\n")
      .map((line) => parseJson(LogLine, line));
    expect(jsonl[0]).toMatchObject({
      type: "task.created",
      payload: { ticket: KEY },
    });

    // `ofs inbox`: the key beside the task id.
    const inbox = await s.run(["inbox"]);
    expect(inbox.out).toContain(`task ${withKey} (ticket ${KEY}) / stage`);
    expect(inbox.out).toContain(`task ${without} / stage`);
    const gates = parseJson(
      z.array(OpenGate),
      (await s.run(["inbox", "--json"])).out,
    );
    expect(gates.find((g) => g.taskId === withKey)?.ticket).toBe(KEY);
    expect(gates.find((g) => g.taskId === without)?.ticket).toBeUndefined();

    // The MCP task record carries it, and leaves it out for a task without one.
    const home = openReadHome({ env: personEnv({ OFS_HOME: s.home }) });
    try {
      const tasks = listTasks(home);
      const record = (id: string) =>
        agentTask(
          present(
            tasks.find((t) => t.id === id),
            `task ${id}`,
          ),
        );
      expect(record(withKey).ticket).toBe(KEY);
      expect(record(without).ticket).toBeUndefined();
    } finally {
      home.close();
    }

    // The rows still agree with the log: a key is read from the log and cached nowhere.
    const verified = parseJson(
      Verification,
      (await s.run(["verify", withKey, "--json"])).out,
    );
    expect(verified.differences).toEqual([]);
  });
});

describe("the key beside the id in what a run reports", () => {
  it("names it when a task is queued, resumed and completed", async () => {
    const s = await scratch("outcome");
    // Queued: the confirmation of `--detach` names the key.
    const queued = await s.run([
      "run",
      "the slice",
      "--factory",
      s.factory,
      "--ticket",
      KEY,
      "--detach",
    ]);
    expect(queued.code, queued.err).toBe(0);
    const taskId = taskIdFrom(queued.out);
    expect(queued.out).toContain(`queued task ${taskId} (ticket ${KEY}) in`);

    // Resumed: the run that stops at the gate, as JSON, carries the key in the outcome.
    const resumed = await s.run(["resume", taskId, "--json"]);
    expect(resumed.code, resumed.err).toBe(0);
    const outcome = parseJson(Outcome, resumed.out);
    expect(outcome).toMatchObject({
      taskId,
      ticket: KEY,
      status: "waiting_gate",
    });

    // Completed: the run that finishes the task names the key, not the id alone.
    const gateId = gateIdFrom((await s.run(["show", taskId])).out);
    const answered = await s.run(["answer", gateId, "approve"]);
    expect(answered.code, answered.err).toBe(0);
    expect(answered.out).toContain(`task ${taskId} (ticket ${KEY}) completed`);
    // A task without a key is still named by its id alone.
    const plain = await start(s, "no slice of its own");
    const plainGate = gateIdFrom((await s.run(["show", plain])).out);
    expect((await s.run(["answer", plainGate, "approve"])).out).toContain(
      `task ${plain} completed`,
    );
  });

  it("names it in what resume, clean, resolve and retry report of a task found by key", async () => {
    const s = await scratch("said");
    const done = await start(s, "the slice", KEY);
    const gateId = gateIdFrom((await s.run(["show", done])).out);
    expect((await s.run(["answer", gateId, "approve"])).code).toBe(0);
    const named = `task ${done} (ticket ${KEY})`;

    // `ofs resume` of a finished task answers from its own text, not from a run.
    const resumed = await s.run(["resume", KEY]);
    expect(resumed.out).toContain(`${named} is completed`);
    // `ofs clean` names the task it cleaned.
    const cleaned = await s.run(["clean", KEY]);
    expect(cleaned.code, cleaned.err).toBe(0);
    expect(cleaned.out).toContain(`${named} in ${s.factory} (completed)`);

    // A failed task, resolved by hand and then retried, says the same.
    const failing = fakeDrivers(
      sampleRules([
        {
          kind: "stage",
          stage: "implement",
          reply: reply.done({ summary: "nothing" }),
        },
      ]),
    );
    const broke = await cli(
      ["run", "the slice that failed", "--factory", s.factory, "--ticket", KEY],
      { home: s.home, cwd: s.home, driverFactory: failing.factory },
    );
    expect(broke.code).toBe(1);
    const failed = taskIdFrom(broke.out);
    const brokeName = `task ${failed} (ticket ${KEY})`;
    expect(broke.out).toContain(`${brokeName} failed:`);
    // Two tasks now carry the key, so these name the task by its id; the key is still printed.
    const resolved = await s.run(["resolve", failed, "--note", "done by hand"]);
    expect(resolved.code, resolved.err).toBe(0);
    expect(resolved.out).toContain(`${brokeName} in ${s.factory} is failed`);
    const retried = await s.run(["retry", failed, "--no-run"]);
    expect(retried.code, retried.err).toBe(0);
    expect(retried.out).toContain(`${brokeName} in ${s.factory} will be`);
  });

  it("shows a long key in full, so the column can always be typed back", async () => {
    const s = await scratch("long");
    // Longer than the column is wide: a cut key could stand for two keys and could name no task.
    const long = "0.2.5-2-rework-of-the-slice";
    const taskId = await start(s, "a slice with a long key", long);
    const listed = await s.run(["tasks", "--factory", s.factory]);
    expect(listed.out).toContain(`${taskId}  ${long}  `);
    expect(listed.out).not.toContain("…");
    // The key the column shows names the task.
    expect((await s.run(["show", long])).out).toContain(`task ${taskId} in`);
  });

  it("lists only the tasks of one key with --ticket, and says so when none has it", async () => {
    const s = await scratch("filter");
    const first = await start(s, "the slice", KEY);
    const again = await start(s, "the slice, redone", KEY);
    const other = await start(s, "another slice", "0.2.5-3");

    const only = parseJson(
      z.array(ListedTask),
      (await s.run(["tasks", "--ticket", KEY, "--json"])).out,
    );
    // Several tasks may carry one key, and all of them are listed, oldest first.
    expect(only.map((t) => t.id)).toEqual([first, again]);
    expect(only.map((t) => t.ticket)).toEqual([KEY, KEY]);
    expect(only.map((t) => t.id)).not.toContain(other);

    const none = await s.run(["tasks", "--ticket", "0.9.9-9"]);
    expect(none.code, none.err).toBe(0);
    expect(none.out).toContain("no tasks");
    expect(none.out).toContain("with the ticket key 0.9.9-9");
  });
});

describe("naming a task by its ticket key", () => {
  it("names the one task that carries it, wherever a task id is taken", async () => {
    const s = await scratch("named");
    const taskId = await start(s, "the slice", KEY);
    const gateId = gateIdFrom((await s.run(["show", taskId])).out);

    expect((await s.run(["show", KEY])).out).toContain(`task ${taskId} in`);
    expect((await s.run(["log", KEY])).out.split("\n")[0]).toBe(
      `task ${taskId} in ${s.factory} (ticket ${KEY})`,
    );
    expect(
      parseJson(Verification, (await s.run(["verify", KEY, "--json"])).out)
        .differences,
    ).toEqual([]);
    // One that changes the task: the key reaches the task, not a row named after the key.
    const answered = await s.run(["answer", gateId, "approve", "--no-run"]);
    expect(answered.code, answered.err).toBe(0);
    const cancelled = await s.run(["cancel", KEY, "--reason", "by key"]);
    expect(cancelled.code, cancelled.err).toBe(0);
    expect(cancelled.out).toContain(taskId);
    const after = parseJson(
      ShownTask,
      (await s.run(["show", KEY, "--json"])).out,
    );
    expect(after.id).toBe(taskId);
    expect(
      parseJson(Verification, (await s.run(["verify", taskId, "--json"])).out)
        .differences,
    ).toEqual([]);
  });

  it("refuses a key several tasks carry, and lists them", async () => {
    const s = await scratch("several");
    const first = await start(s, "the slice", KEY);
    const again = await start(s, "the slice, redone", KEY);
    const shown = await s.run(["show", KEY]);
    expect(shown.code).toBe(2);
    expect(shown.err).toContain(`2 tasks carry the ticket key "${KEY}"`);
    expect(shown.err).toContain(first);
    expect(shown.err).toContain(again);
    expect(shown.err).toContain("Name the one you mean by its task id");
    // Each of them is still reachable by its own id.
    expect((await s.run(["show", first])).code).toBe(0);
    expect((await s.run(["show", again])).code).toBe(0);
  });

  it("refuses a word that is neither a task id nor a key of any task", async () => {
    const s = await scratch("neither");
    await start(s, "the slice", KEY);
    const shown = await s.run(["show", "nonsense"]);
    expect(shown.code).toBe(2);
    expect(shown.err).toContain("is not a task id");
    expect(shown.err).toContain("ticket key");
  });

  it("refuses a key shaped like a task id at ofs run, before the task exists", async () => {
    const s = await scratch("shaped");
    const run = await s.run([
      "run",
      "a key that could never find its task",
      "--factory",
      s.factory,
      "--ticket",
      "t-k3m9qa",
    ]);
    expect(run.code).toBe(2);
    expect(run.err).toContain("is not a ticket key");
    expect(run.err).toContain("shaped like a task id");
    expect((await s.run(["tasks", "--json"])).out.trim()).toBe("[]");
  });
});

describe("the commands that narrow by a task", () => {
  it("names the key in the header of ofs show --times, in text and in JSON", async () => {
    const s = await scratch("times");
    const taskId = await start(s, "the slice", KEY);
    const times = await s.run(["show", KEY, "--times"]);
    expect(times.code, times.err).toBe(0);
    expect(times.out).toContain(`task ${taskId} (ticket ${KEY}):`);
    const asJson = parseJson(
      z.looseObject({ taskId: z.string(), ticket: z.string().optional() }),
      (await s.run(["show", KEY, "--times", "--json"])).out,
    );
    expect(asJson).toMatchObject({ taskId, ticket: KEY });
    // A task without a key keeps the plain header.
    const plain = await start(s, "no slice of its own");
    expect((await s.run(["show", plain, "--times"])).out).toContain(
      `task ${plain}:`,
    );
  });

  it("narrows ofs improve --report to one task named by its key", async () => {
    const s = await scratch("improve");
    // Two tasks with a signal each (a person cancelled them), so the report counts one and
    // leaves the other out: an answer that ignored `--task` would count both.
    const keyed = await start(s, "the slice", KEY);
    const other = await start(s, "another slice", "0.2.5-3");
    for (const task of [keyed, other])
      expect((await s.run(["cancel", task, "--reason", "by hand"])).code).toBe(
        0,
      );

    const base = ["improve", "--report", "--factory", s.factory, "--json"];
    const all = parseJson(Report, (await s.run(base)).out);
    expect(all.signals).toBe(2);
    expect(all.task).toBeUndefined();

    const byKey = parseJson(
      Report,
      (await s.run([...base, "--task", KEY])).out,
    );
    // The report says which task it is of — the id the key resolved to — and counts its signal
    // alone, with the other task's left out.
    expect(byKey.task).toBe(keyed);
    expect(byKey.signals).toBe(1);
    expect(byKey.excluded.otherTasks).toBe(1);
    // The task id gives the same report as its key.
    expect(
      parseJson(Report, (await s.run([...base, "--task", keyed])).out),
    ).toEqual(byKey);
    // Another task's key gives a different one, of that task.
    const byOther = parseJson(
      Report,
      (await s.run([...base, "--task", "0.2.5-3"])).out,
    );
    expect(byOther.task).toBe(other);

    // A key no task of the factory carries is a usage error that says both halves of the rule.
    const unknown = await s.run([...base, "--task", "0.9.9-9"]);
    expect(unknown.code).not.toBe(0);
    expect(`${unknown.err}${unknown.out}`).toContain("ticket key");

    // A proposal (no --report) resolves the key too, in the factory it chooses: it counts the
    // signals of that task alone, which it could not do with the key unresolved or ignored.
    const pattern = present(
      byKey.patterns.find((p) => p.candidate)?.id,
      "a candidate of the keyed task",
    );
    const proposal = await s.run([
      "improve",
      "--factory",
      s.factory,
      "--task",
      KEY,
      "--pattern",
      pattern,
    ]);
    const said = `${proposal.out}${proposal.err}`;
    expect(said).toContain(`${pattern}  1 signals, 1 tasks`);
    expect(said).not.toContain("is not a candidate");
  });

  it("refuses a key of a factory that has never run, instead of failing on its missing store", async () => {
    const s = await scratch("unrun");
    const fresh = "never-run-factory";
    await registerFactory(
      writeFactory(temp("never-run"), { name: fresh, repositories: [] }),
      { env: personEnv({ OFS_HOME: s.home }) },
    );
    const base = ["improve", "--report", "--factory", fresh];
    // A task id needs no store: the report of a factory never run is the empty one it always was.
    const byId = await s.run([...base, "--task", "t-zzzzzz", "--json"]);
    expect(byId.code, byId.err).toBe(0);
    expect(parseJson(Report, byId.out).signals).toBe(0);
    // A key needs one, and a factory without a store carries no key: a usage error (exit 2).
    const byKey = await s.run([...base, "--task", KEY]);
    expect(byKey.code).toBe(2);
    expect(byKey.err).toContain(`names no task of ${fresh}`);
  });

  it("takes a key with dots at ofs run and refuses one with a separator", async () => {
    const s = await scratch("dots");
    const taskId = await start(s, "a slice of 0.2.5", KEY);
    expect(
      parseJson(ShownTask, (await s.run(["show", taskId, "--json"])).out)
        .ticket,
    ).toBe(KEY);
    const refused = await s.run([
      "run",
      "a key with a separator",
      "--factory",
      s.factory,
      "--ticket",
      "0.2.5/2",
    ]);
    expect(refused.code).toBe(2);
    expect(refused.err).toContain("is not a ticket key");
  });
});
