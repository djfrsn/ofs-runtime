/**
 * `taskTimes` (`src/exec/times.ts`) and the text of `ofs show <task> --times`: a task with two
 * visits of a stage, a failed check and a gate, with the times of `times-sample.ts`; the same
 * log as it was written before turns carried their times; and the relations that hold for the
 * machine's own times, whatever they are.
 */
import { describe, expect, it } from "vitest";
import {
  durationText,
  renderTaskTimes,
} from "../../src/cli/actions/show-times.js";
import type { OfsEvent } from "../../src/exec/events.js";
import {
  commandTimes,
  taskTimes,
  type TimesRow,
} from "../../src/exec/times.js";
import type { ToolCallRecord } from "../../src/model/types.js";
import { Executor } from "../../src/exec/executor.js";
import { FakeAgent, reply } from "../../src/exec/fake-agent.js";
import { Store } from "../../src/exec/store.js";
import { drive, useTempHome } from "./helpers.js";
import {
  beforeTurnTimes,
  call,
  retimed,
  runTimesSample,
  timesFactory,
} from "./times-sample.js";

const ctx = useTempHome();

/** The parts a row's wall time is made of. */
const parts = (row: TimesRow) =>
  row.agentMs +
  row.checksMs +
  row.commandsMs +
  row.gateMs +
  row.noRunnerMs +
  row.runtimeMs;

describe("taskTimes", () => {
  it("splits a task with two visits, a failed check and a gate, and the rows add up to the task", async () => {
    const run = await runTimesSample(ctx.home);
    const times = taskTimes(retimed(run.events), run.turns);
    expect(times.turnsWithoutTimes).toBe(0);
    expect(times.visits.map((v) => [v.stage, v.visit])).toEqual([
      ["implement", 1],
      ["implement", 2],
    ]);
    const [first, second] = times.visits;
    // Visit 1: two turns of a minute (45 s and 20 s of tools), the check twice, then the gate,
    // open from its event to its answer five minutes after the runner stopped.
    expect(first).toMatchObject({
      turns: 2,
      agentMs: 120_000,
      toolMs: 65_000,
      modelMs: 55_000,
      unsplitMs: 0,
      checks: 2,
      checksMs: 20_000,
      gateMs: 302_000,
    });
    // Visit 2: one turn, 30 s of tools (the call without times is in none), the check once.
    expect(second).toMatchObject({
      turns: 1,
      agentMs: 60_000,
      toolMs: 30_000,
      modelMs: 30_000,
      checks: 1,
      checksMs: 10_000,
      gateMs: 302_000,
    });
    // Every stretch of time is in exactly one part of one row.
    for (const row of [times.beforeFirstStage, ...times.visits])
      expect(parts(row)).toBe(row.wallMs);
    expect(times.task.wallMs).toBe(
      times.beforeFirstStage.wallMs +
        (first?.wallMs ?? 0) +
        (second?.wallMs ?? 0),
    );
    expect(times.task.wallMs).toBe(
      Date.parse(times.endedAt ?? "") - Date.parse(times.startedAt ?? ""),
    );
    // The wait for the first runner is before the first stage, and it is no runner's time.
    expect(times.beforeFirstStage.noRunnerMs).toBeGreaterThanOrEqual(5000);
    expect(times.checks).toMatchObject([
      {
        stage: "implement",
        name: "ok",
        ms: 30000,
        runs: [
          { visit: 1, attempt: 1, passed: false },
          { visit: 1, attempt: 2, passed: true },
          { visit: 2, attempt: 1, passed: true },
        ],
      },
    ]);
    expect(times.checks[0]?.runs.map((r) => r.eventId)).toEqual(
      run.events.filter((e) => e.type === "check.ran").map((e) => e.id),
    );
    expect(times.commands).toEqual([
      { command: "npm run check", runs: 3, timedRuns: 3, ms: 90_000 },
      { command: "git status", runs: 1, timedRuns: 1, ms: 15_000 },
      { command: "npm test", runs: 1, timedRuns: 0, ms: 0 },
    ]);
  });
});

describe("the times report", () => {
  it("prints the report", async () => {
    const run = await runTimesSample(ctx.home);
    const text = renderTaskTimes(
      "t-sample",
      taskTimes(retimed(run.events), run.turns),
    );
    expect(text).toMatchInlineSnapshot(`
      "task t-sample: 14 min 29 s from 2026-03-01T10:00:01.000Z to 2026-03-01T10:14:30.000Z (its first and last event)
                                       wall      agent       model       tools  checks   gate open  no runner  runtime
        task                    14 min 29 s  3 min 0 s  1 min 25 s  1 min 35 s  30.0 s  10 min 4 s     17.0 s   38.0 s
        before the first stage       11.0 s       0 ms        0 ms        0 ms    0 ms        0 ms      7.0 s    4.0 s
        implement #1             7 min 46 s  2 min 0 s      55.0 s   1 min 5 s  20.0 s   5 min 2 s      5.0 s   19.0 s
        implement #2             6 min 32 s  1 min 0 s      30.0 s      30.0 s  10.0 s   5 min 2 s      5.0 s   15.0 s
        3 agent turns, 3 check runs
        runtime checks, by time:
          implement/ok: 3 runs, 1 failed, 30.0 s (node -e "require('node:fs').accessSync('ok.txt')")
        commands of the agents' tool calls, by time:
          npm run check: 3 runs, 1 min 30 s
          git status: 1 run, 15.0 s
          npm test: 1 run, time not recorded
      "
    `);
  });

  it("reads a log from before turns carried their times: agent time from the events, not split, and it says so", async () => {
    const run = await runTimesSample(ctx.home);
    const turns = run.turns.map((turn) => ({
      kind: turn.kind,
      toolCalls: turn.toolCalls.map((c) => call(c.command ?? "")),
    }));
    const times = taskTimes(beforeTurnTimes(retimed(run.events)), turns);
    expect(times.turnsWithoutTimes).toBe(3);
    // A turn's two events are a minute apart in this log, and the first turn's are a second
    // more: the event of its new session lies between them.
    expect(times.task).toMatchObject({
      turns: 3,
      agentMs: 181_000,
      unsplitMs: 181_000,
      modelMs: 0,
      toolMs: 0,
      checksMs: 30_000,
    });
    expect(times.commands).toEqual([
      { command: "npm run check", runs: 3, timedRuns: 0, ms: 0 },
      { command: "git status", runs: 1, timedRuns: 0, ms: 0 },
      { command: "npm test", runs: 1, timedRuns: 0, ms: 0 },
    ]);
    // Nothing of that log says a turn is running, and the clock of the report changes nothing.
    expect(times.running).toBeUndefined();
    expect(times.task.turnsRunning).toBe(0);
    const text = renderTaskTimes("t-old", times);
    expect(
      renderTaskTimes(
        "t-old",
        taskTimes(beforeTurnTimes(retimed(run.events)), turns, {
          now: Date.parse("2027-01-01T00:00:00.000Z"),
        }),
      ),
    ).toBe(text);
    expect(text).toContain(
      "times inside turns were not recorded for 3 of 3 turns",
    );
    expect(text).toContain("npm run check: 3 runs, time not recorded");
  });

  it("holds its relations on the machine's own times", async () => {
    const run = await runTimesSample(ctx.home);
    const times = taskTimes(run.events, run.turns);
    for (const row of [times.task, times.beforeFirstStage, ...times.visits]) {
      expect(row.toolMs).toBeLessThanOrEqual(row.agentMs);
      expect(row.modelMs + row.toolMs + row.unsplitMs).toBe(row.agentMs);
      expect(row.gateMs + row.noRunnerMs).toBeLessThanOrEqual(row.wallMs);
      for (const ms of [
        row.runtimeMs,
        row.checksMs,
        row.gateMs,
        row.noRunnerMs,
      ])
        expect(ms).toBeGreaterThanOrEqual(0);
    }
    expect(times.task.turns).toBe(3);
    expect(times.task.checks).toBe(3);
    expect(Date.parse(times.endedAt ?? "")).toBeGreaterThanOrEqual(
      Date.parse(times.startedAt ?? ""),
    );
  });

  it("has nothing to say about a task with no event", () => {
    const times = taskTimes([], []);
    expect(times.task.wallMs).toBe(0);
    expect(times.visits).toEqual([]);
    expect(renderTaskTimes("t-none", times)).toBe(
      "task t-none: no event yet\n",
    );
  });
});

describe("taskTimes and a turn that did not return", () => {
  it("counts a turn that never returned as agent time up to the event that ended it, not as the runtime's", async () => {
    const factory = timesFactory(ctx.home, "failing");
    const store = Store.open(factory);
    let fail = true;
    const driver = new FakeAgent(
      () => {
        if (fail) {
          fail = false;
          throw new Error("the agent process exited");
        }
        return reply.done({ s: 1 }, { files: { "ok.txt": "ok\n" } });
      },
      { sessions: store.sessions },
    );
    const executor = new Executor({ factory, store, driver });
    const task = executor.createTask("Do the work.");
    await expect(executor.run(task.id)).rejects.toThrow(
      "the agent process exited",
    );
    const { outcome } = await drive(executor, task.id, [
      { gate: "ship", choice: "ship" },
    ]);
    expect(outcome.status).toBe("completed");
    const events = retimed(store.events(task.id));
    expect(events.map((e) => e.type)).toContain("error");
    const times = taskTimes(events, store.turns(task.id));
    // Half a minute until the turn failed, and the minute of the turn that was asked again.
    expect(times.task).toMatchObject({
      turns: 1,
      turnsUnfinished: 1,
      agentMs: 90_000,
      unsplitMs: 30_000,
      modelMs: 60_000,
    });
    // The runner of the second run is logged after the turn it started with: that turn's
    // minute is a runner's time all the same.
    const types = events.map((e) => e.type);
    const asked = types.lastIndexOf("turn.started");
    expect(types.slice(asked, types.indexOf("turn.completed"))).toContain(
      "runner.started",
    );
    expect(parts(times.task)).toBe(times.task.wallMs);
    const text = renderTaskTimes(task.id, times);
    expect(text).toContain("1 turn did not return");
    expect(text).toContain("not split");
  });
});

/** The sample's log cut after its first `turn.started`: a task whose first turn is in flight. */
function untilFirstTurn(events: OfsEvent[]): OfsEvent[] {
  const index = events.findIndex((event) => event.type === "turn.started");
  expect(index).toBeGreaterThan(0);
  return events.slice(0, index + 1);
}

/** The session key and the time of the `turn.started` the log ends with. */
function openTurnOf(events: OfsEvent[]) {
  const last = events.at(-1);
  if (last?.type !== "turn.started")
    throw new Error("the log does not end with a turn.started");
  return { sessionKey: last.payload.sessionKey, at: Date.parse(last.time) };
}

const iso = (ms: number) => new Date(ms).toISOString();

/** An `execute` call of the running turn, in milliseconds since the epoch; no end: still running. */
function running(command: string, start: number, end?: number): ToolCallRecord {
  const record: ToolCallRecord = { kind: "execute", title: command, command };
  record.startedAt = iso(start);
  if (end !== undefined) record.endedAt = iso(end);
  return record;
}

describe("taskTimes and the turn that is running now", () => {
  it("names the running turn, counts it to the clock the report is given, and splits it by the calls so far", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { sessionKey, at } = openTurnOf(events);
    const now = at + 40 * 60_000;
    const live = {
      sessionKey,
      toolCalls: [
        running("npm run check", at + 60_000, at + 600_000),
        // The call the question is about: it has run for the last half hour and has not ended.
        running("npx vitest run test", at + 700_000),
      ],
    };
    const times = taskTimes(events, [], { now, running: live });
    expect(times.running).toEqual({
      sessionKey,
      startedAt: iso(at),
      reportedAt: iso(now),
      ms: 2_400_000,
      toolCalls: 2,
      openToolCalls: 1,
      toolMs: 540_000 + (now - (at + 700_000)),
    });
    // Its time is the agent's, in the visit it runs in, and it is no turn that did not return.
    const visit = times.visits.at(-1);
    expect(visit).toMatchObject({
      stage: "implement",
      turns: 0,
      turnsUnfinished: 0,
      turnsRunning: 1,
      agentMs: 2_400_000,
      toolMs: 2_240_000,
      modelMs: 160_000,
      unsplitMs: 0,
    });
    expect(times.task.turnsRunning).toBe(1);
    // The task is counted to the moment of the report, and the parts of a row still add up.
    expect(times.task.wallMs).toBe(now - Date.parse(times.startedAt ?? ""));
    for (const row of [times.beforeFirstStage, ...times.visits])
      expect(parts(row)).toBe(row.wallMs);
    // A report made a minute later says the same turn has run a minute longer.
    const later = taskTimes(events, [], { now: now + 60_000, running: live });
    expect(later.running?.ms).toBe(2_460_000);
    expect(later.task.wallMs).toBe(times.task.wallMs + 60_000);
    const text = renderTaskTimes("t-live", times);
    expect(text).toContain(
      `from ${times.startedAt} to ${iso(now)} (its first event and the time of this report: a turn is running)`,
    );
    expect(text).toContain("0 agent turns, 1 running, 0 check runs");
    expect(text).toContain(
      `a turn is running: it started at ${iso(at)} in session ${sessionKey} and has run 40 min 0 s so far, measured to the time of this report (${iso(now)}); 2 tool calls recorded so far, 1 not ended, 37 min 20 s of it in tool calls.`,
    );
  });

  it("says a running turn has no split when its runner recorded no tool call", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { sessionKey, at } = openTurnOf(events);
    const times = taskTimes(events, [], {
      now: at + 90_000,
      running: { sessionKey, toolCalls: [] },
    });
    expect(times.running).toMatchObject({ ms: 90_000, toolCalls: 0 });
    expect(times.running?.toolMs).toBeUndefined();
    expect(times.task).toMatchObject({ unsplitMs: 90_000, toolMs: 0 });
    expect(renderTaskTimes("t-live", times)).toContain(
      "0 tool calls recorded so far, no tool call of it carries times",
    );
  });

  it("reports a turn whose runner died as a turn that did not return, however late the report is made", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { at } = openTurnOf(events);
    // No record of a live runner reaches the report: the runner that wrote one no longer holds
    // the task's lease (`times-running.test.ts`), so the report is the one the log alone gives.
    const times = taskTimes(events, [], { now: at + 40 * 60_000 });
    expect(times.running).toBeUndefined();
    expect(times.task.turnsRunning).toBe(0);
    expect(times.task.agentMs).toBe(0);
    expect(times.task.wallMs).toBe(
      Date.parse(times.endedAt ?? "") - Date.parse(times.startedAt ?? ""),
    );
    const text = renderTaskTimes("t-dead", times);
    expect(text).toContain("(its first and last event)");
    expect(text).not.toContain("running");
    // However much later it is made, it is the same report.
    expect(renderTaskTimes("t-dead", taskTimes(events, [], {}))).toBe(text);
    expect(
      renderTaskTimes("t-dead", taskTimes(events, [], { now: at + 1 })),
    ).toBe(text);
  });
});

/** A command an agent wrote as a page of shell, with a line for each file it looks at. */
const PAGE = `set -euo pipefail
for file in $(git ls-files 'src/**/*.ts'); do
  npx vitest run --reporter dot "$file" || echo "the suite failed on $file"
done`;

describe("a long command in the table of commands", () => {
  const commands = commandTimes([
    {
      kind: "stage",
      toolCalls: [call(PAGE, 0, 30), call(`${PAGE} --bail`, 0, 10)],
    },
  ]);

  it("keeps the whole command, with its blanks made one, and groups by it", () => {
    expect(commands).toHaveLength(2);
    expect(commands[0]?.command).toBe(PAGE.replaceAll(/\s+/g, " "));
    // The two differ only after the cut, and they are two entries all the same.
    expect(commands[1]?.command).toBe(`${PAGE.replaceAll(/\s+/g, " ")} --bail`);
  });

  it("prints one line that fits, cut with a mark, and the whole command with the flag", async () => {
    const run = await runTimesSample(ctx.home);
    const times = { ...taskTimes(retimed(run.events), run.turns), commands };
    const lines = renderTaskTimes("t-long", times)
      .split("\n")
      .filter((line) => line.includes("set -euo"));
    expect(lines).toHaveLength(2);
    for (const line of lines) {
      expect(line.length).toBeLessThanOrEqual(80);
      expect(line).toContain("…");
    }
    // Both lines are cut to the same text; what tells them apart is in --json and with --wide.
    expect(lines[0]?.replace("30.0 s", "10.0 s")).toBe(lines[1]);
    expect(
      renderTaskTimes("t-long", times).includes("--wide or --json prints it"),
    ).toBe(true);
    const wide = renderTaskTimes("t-long", times, { wide: true });
    expect(wide).toContain(
      `    ${PAGE.replaceAll(/\s+/g, " ")}: 1 run, 30.0 s`,
    );
    expect(wide).not.toContain("…");
  });
});

describe("commandTimes", () => {
  it("leaves out a judge's turns and tool calls that are not commands", () => {
    expect(
      commandTimes([
        { kind: "judge", toolCalls: [call("cat rubric.md", 0, 1)] },
        {
          kind: "stage",
          toolCalls: [{ kind: "edit", title: "edit a.ts", startedAt: "x" }],
        },
      ]),
    ).toEqual([]);
  });
});

describe("durationText", () => {
  it("writes a duration in the unit a person reads it in", () => {
    expect(durationText(0)).toBe("0 ms");
    expect(durationText(850)).toBe("850 ms");
    expect(durationText(12_340)).toBe("12.3 s");
    expect(durationText(542_000)).toBe("9 min 2 s");
    expect(durationText(3_900_000)).toBe("1 h 5 min");
  });
});
