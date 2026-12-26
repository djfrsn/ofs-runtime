/**
 * The report of `ofs show <task> --times` for a task whose turn is running at the moment the
 * report is made (394): what it says of that turn, its split and its commands, and what
 * it does with a record that is not the turn the log holds open — one of an earlier turn of the
 * same conversation, or none at all because the runner that wrote one is gone.
 */
import { describe, expect, it } from "vitest";
import { renderTaskTimes } from "../../src/cli/actions/show-times.js";
import type { OfsEvent } from "../../src/exec/events.js";
import { taskTimes, type TimesRow } from "../../src/exec/times.js";
import type { ToolCallRecord } from "../../src/model/types.js";
import { useTempHome } from "./helpers.js";
import { retimed, runTimesSample } from "./times-sample.js";

const ctx = useTempHome();

/** The kinds a row's wall time is made of. */
const parts = (row: TimesRow) =>
  Object.values(row.kinds).reduce((ms, kind) => ms + kind, 0);

/** The sample's log cut after its first `turn.started`: a task whose first turn is in flight. */
function untilFirstTurn(events: OfsEvent[]): OfsEvent[] {
  const index = events.findIndex((event) => event.type === "turn.started");
  expect(index).toBeGreaterThan(0);
  return events.slice(0, index + 1);
}

/** The session key, the id and the time of the `turn.started` the log ends with. */
function openTurnOf(events: OfsEvent[]) {
  const last = events.at(-1);
  if (last?.type !== "turn.started")
    throw new Error("the log does not end with a turn.started");
  return {
    sessionKey: last.payload.sessionKey,
    startedEvent: last.id,
    at: Date.parse(last.time),
  };
}

/** A runner has the task, and the machine says nothing more of it. */
const live = { waits: [] };

const iso = (ms: number) => new Date(ms).toISOString();

/** An `execute` call of the running turn, in milliseconds since the epoch; no end: still running. */
function running(command: string, start: number, end?: number): ToolCallRecord {
  const record: ToolCallRecord = {
    kind: "execute",
    title: command,
    command,
    status: end === undefined ? "in_progress" : "completed",
  };
  record.startedAt = iso(start);
  if (end !== undefined) record.endedAt = iso(end);
  return record;
}

describe("taskTimes and the turn that is running now", () => {
  it("names the running turn, counts it to the clock the report is given, and splits it by the calls so far", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { sessionKey, startedEvent, at } = openTurnOf(events);
    const now = at + 40 * 60_000;
    const turn = {
      sessionKey,
      startedEvent,
      toolCalls: [
        running("npm run check", at + 60_000, at + 600_000),
        // The call the question is about: it has run for the last half hour and has not ended.
        running("npx vitest run test", at + 700_000),
      ],
    };
    const times = taskTimes(events, [], { now, live, running: turn });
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
      kinds: { commands: 2_240_000, thinking: 160_000, agent: 0 },
    });
    expect(times.task.turnsRunning).toBe(1);
    // The task is counted to the moment of the report, and the parts of a row still add up.
    expect(times.task.wallMs).toBe(now - Date.parse(times.startedAt ?? ""));
    for (const row of [times.beforeFirstStage, ...times.visits])
      expect(parts(row)).toBe(row.wallMs);
    // A report made a minute later says the same turn has run a minute longer.
    const later = taskTimes(events, [], {
      now: now + 60_000,
      live,
      running: turn,
    });
    expect(later.running?.ms).toBe(2_460_000);
    expect(later.task.wallMs).toBe(times.task.wallMs + 60_000);
    const text = renderTaskTimes("t-live", times);
    expect(text).toContain(
      `from ${times.startedAt} to ${iso(now)} (its first event and the time of this report: a turn is running)`,
    );
    expect(text).toContain("0 agent turns, 1 running, 0 check runs");
    // The commands of the running turn are in the table, the one still running counted to the
    // moment of the report and named as running: that is the question the report answers.
    expect(times.commands).toEqual([
      {
        command: "npx vitest run test",
        runs: 1,
        timedRuns: 0,
        runningRuns: 1,
        ms: 1_700_000,
      },
      { command: "npm run check", runs: 1, timedRuns: 1, ms: 540_000 },
    ]);
    expect(text).toContain(
      "    npx vitest run test: 1 run, 28 min 20 s, 1 still running\n",
    );
    expect(text).toContain("    npm run check: 1 run, 9 min 0 s\n");
    expect(text).toContain(
      `a turn is running: it started at ${iso(at)} in session ${sessionKey} and has run 40 min 0 s so far, measured to the time of this report (${iso(now)}); 2 tool calls recorded so far, 1 not ended, 37 min 20 s of it in tool calls, and its commands are in the table below.`,
    );
  });

  it("counts a running turn without a tool call as thinking", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { sessionKey, startedEvent, at } = openTurnOf(events);
    const times = taskTimes(events, [], {
      now: at + 90_000,
      live,
      running: { sessionKey, startedEvent, toolCalls: [] },
    });
    expect(times.running).toMatchObject({ ms: 90_000, toolCalls: 0 });
    expect(times.running?.toolMs).toBeUndefined();
    expect(times.task).toMatchObject({
      kinds: { thinking: 90_000, commands: 0, agent: 0 },
    });
    expect(renderTaskTimes("t-live", times)).toContain(
      "0 tool calls recorded so far, no tool call of it carries times",
    );
  });

  it("says nothing of commands in the table when the running turn has none", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { sessionKey, startedEvent, at } = openTurnOf(events);
    const times = taskTimes(events, [], {
      now: at + 5000,
      live,
      running: { sessionKey, startedEvent, toolCalls: [] },
    });
    const text = renderTaskTimes("t-fresh", times);
    expect(text).toContain("a turn is running: it started at");
    expect(text).not.toContain("its commands are in the table");
    expect(text).toContain(
      "  commands of the agents' tool calls: none recorded\n",
    );
  });
});

describe("taskTimes and a call that ran for nobody", () => {
  /** The refused call of these tests, as the policy and then the adapter left it. */
  const refusedAt = (start: number, end?: number): ToolCallRecord => {
    const record: ToolCallRecord = {
      kind: "execute",
      title: "rm -rf /",
      command: "rm -rf /",
      startedAt: iso(start),
      permission: "denied",
      permissionAt: iso(start),
    };
    if (end === undefined) return record;
    return { ...record, endedAt: iso(end), status: "failed" };
  };

  it("counts a call the permission policy refused as neither running nor tool time", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { sessionKey, startedEvent, at } = openTurnOf(events);
    const times = taskTimes(events, [], {
      now: at + 600_000,
      live,
      running: {
        sessionKey,
        startedEvent,
        toolCalls: [refusedAt(at + 60_000)],
      },
    });
    // The call never ran: it is in the count of recorded calls, in no open call and in no time.
    expect(times.running).toMatchObject({ toolCalls: 1, openToolCalls: 0 });
    expect(times.running?.toolMs).toBe(0);
    expect(times.task).toMatchObject({
      kinds: { commands: 0, thinking: 600_000 },
    });
    expect(times.commands).toEqual([
      { command: "rm -rf /", runs: 1, timedRuns: 0, ms: 0 },
    ]);
    expect(renderTaskTimes("t-denied", times)).toContain(
      "    rm -rf /: 1 run, time not recorded\n",
    );
  });

  it("counts no time for a refused call that its adapter then reported as failed", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { sessionKey, startedEvent, at } = openTurnOf(events);
    // The policy said no, and the agent's adapter closed the call as failed a minute later: the
    // minute is not the tools', because nothing ran.
    const times = taskTimes(events, [], {
      now: at + 600_000,
      live,
      running: {
        sessionKey,
        startedEvent,
        toolCalls: [refusedAt(at + 60_000, at + 120_000)],
      },
    });
    expect(times.running).toMatchObject({ toolCalls: 1, openToolCalls: 0 });
    expect(times.running?.toolMs).toBe(0);
    expect(times.task).toMatchObject({
      kinds: { commands: 0, thinking: 600_000 },
    });
    expect(times.commands).toEqual([
      { command: "rm -rf /", runs: 1, timedRuns: 0, ms: 0 },
    ]);
  });

  it("counts no time for a call the agent reported and left waiting", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { sessionKey, startedEvent, at } = openTurnOf(events);
    // An agent reports a call as `pending` before it asks for permission to run it: nothing of
    // it has begun, and the policy may yet refuse it.
    const waiting: ToolCallRecord = {
      kind: "execute",
      title: "rm -rf /",
      command: "rm -rf /",
      status: "pending",
      startedAt: iso(at + 60_000),
    };
    const times = taskTimes(events, [], {
      now: at + 600_000,
      live,
      running: { sessionKey, startedEvent, toolCalls: [waiting] },
    });
    expect(times.running).toMatchObject({ toolCalls: 1, openToolCalls: 0 });
    expect(times.running?.toolMs).toBe(0);
    expect(times.commands).toEqual([
      { command: "rm -rf /", runs: 1, timedRuns: 0, ms: 0 },
    ]);
    const text = renderTaskTimes("t-waiting", times);
    expect(text).toContain("    rm -rf /: 1 run, time not recorded\n");
    expect(text).not.toContain("still running");
  });
});

describe("taskTimes and a record that is not the turn running now", () => {
  it("takes no record of another turn of the same conversation for the turn that is open", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { sessionKey, at } = openTurnOf(events);
    // A record a delete that failed left behind, of the turn before this one: the session is the
    // same, the `turn.started` it names is not, so it is not this turn.
    const times = taskTimes(events, [], {
      now: at + 40 * 60_000,
      live,
      running: {
        sessionKey,
        startedEvent: "e-earlierone",
        toolCalls: [running("npx vitest run test", at - 600_000)],
      },
    });
    expect(times.running).toBeUndefined();
    expect(times.task.turnsRunning).toBe(0);
    expect(times.commands).toEqual([]);
  });

  it("counts the time since a runner died as a wait for the next one", async () => {
    const run = await runTimesSample(ctx.home);
    const events = untilFirstTurn(retimed(run.events));
    const { at } = openTurnOf(events);
    // No record of a live runner reaches the report: the runner that wrote one no longer holds
    // the task's lease (`times-running.test.ts`).
    const times = taskTimes(events, [], { now: at + 40 * 60_000 });
    expect(times.running).toBeUndefined();
    expect(times.task.turnsRunning).toBe(0);
    // The log ends with the turn's start, so nothing says how long the runner lived. From there
    // on the task waits for a runner to take it.
    expect(times.task.kinds.agent).toBe(0);
    const waited = times.visits.at(-1)?.attempts.at(-1)?.stretches.at(-1);
    expect(waited).toEqual({ kind: "machine-wait", start: iso(at) });
    expect(times.task.wallMs).toBe(
      at + 40 * 60_000 - Date.parse(times.startedAt ?? ""),
    );
    const text = renderTaskTimes("t-dead", times);
    expect(text).toContain(
      "(its first event and the time of this report: the task has not ended)",
    );
    expect(text).not.toContain("running");
  });
});
