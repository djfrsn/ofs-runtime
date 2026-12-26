// @module-tag ordinary
/**
 * Where a task's time went, stretch by stretch (`TaskTimes.visits[].attempts[].stretches`): what
 * each part of a log is counted as, and that the stretches are the whole time whatever the log is.
 */
import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { GROUP_OF, STRETCH_KINDS } from "../../src/exec/stretches.js";
import type { LiveWork } from "../../src/exec/times-fold.js";
import { taskTimes, type TimesOptions } from "../../src/exec/times.js";
import {
  at,
  BEGAN,
  checksOf,
  expectWhole,
  ran,
  shownByAttempt,
  TimesLog,
} from "./times-log.js";

/** The times of a log, checked for what holds of every one. */
function timesOf(log: TimesLog, options?: TimesOptions) {
  const times = taskTimes(log.events, log.turns, options);
  expectWhole(times);
  return times;
}

const now = (second: number) => BEGAN + second * 1000;

/** The next round of the task (`ofs reopen`). */
const reopened = (log: TimesLog): TimesLog =>
  log.write("task.reopened", {
    round: 2,
    from: "implement",
    reason: "main is red",
    ended: "completed",
    again: ["implement"],
    by: "human",
    channel: "cli",
    position: { stack: [], phase: { kind: "done" } },
  });

describe("the stretches of a finished task", () => {
  it("are in order for each attempt and add up to it, its visit and the task", () => {
    const log = new TimesLog();
    log.at(0).step().at(5).runner().at(6).enter("implement").step();
    log.at(7).turn(1).at(67);
    log.returned(60, [ran("a", 17, 37), ran("b", 30, 47)]);
    log.step(checksOf("implement"));
    log.at(78).check(10).step();
    log.at(79).turn(2).at(109).returned(30, []).step(checksOf("implement"));
    log.at(119).check(10).step();
    log.at(120).enter("review").at(121).turn().at(141).returned(20, []);
    log.step().write("task.completed", { result: null }).stopped();
    const times = timesOf(log);
    expect(shownByAttempt(times)).toEqual({
      "-": ["machine-wait 0 5", "setup 5 1"],
      "implement #1/1": [
        "setup 6 1",
        "thinking 7 10",
        "commands 17 30",
        "thinking 47 20",
        "setup 67 1",
        "checks 68 10",
        "setup 78 1",
      ],
      "implement #1/2": ["thinking 79 30", "checks 109 10", "setup 119 1"],
      "review #1/1": ["setup 120 1", "thinking 121 20"],
    });
    expect(times.visits[0]?.attempts.map(({ ms }) => ms)).toEqual([
      73_000, 41_000,
    ]);
    expect(times.visits[0]?.wallMs).toBe(114_000);
    expect(times.task.wallMs).toBe(141_000);
  });

  it("have a group each: work, waiting, or the setup on its own", () => {
    const groups = STRETCH_KINDS.map((kind) => `${kind}: ${GROUP_OF[kind]}`);
    expect(groups).toEqual([
      "thinking: work",
      "commands: work",
      "agent: work",
      "checks: work",
      "machine-wait: waiting",
      "forge-wait: waiting",
      "approval: waiting",
      "setup: setup",
    ]);
  });
});

describe("a wait for the machine", () => {
  it("is taken out of the command it was in", () => {
    const log = new TimesLog();
    log.runner().enter("implement").turn().at(100);
    log.returned(100, [ran("ofs exec -- npm test", 10, 90)]);
    log.step().waited("exec", 50, 12);
    const times = timesOf(log);
    expect(shownByAttempt(times)["implement #1/1"]).toEqual([
      "thinking 0 10",
      "commands 10 2",
      "machine-wait 12 50",
      "commands 62 28",
      "thinking 90 10",
    ]);
    expect(times.commands[0]).toMatchObject({ runs: 1, ms: 30_000 });
  });

  it("comes before the check that waited, and none of it is setup", () => {
    const log = new TimesLog();
    log.runner().enter("implement").turn().at(10).returned(10, []);
    log.step(checksOf("implement")).at(100).waited("check", 60).check(30);
    const times = timesOf(log);
    expect(shownByAttempt(times)["implement #1/1"]).toEqual([
      "thinking 0 10",
      "machine-wait 10 60",
      "checks 70 30",
    ]);
    expect(times.task.kinds.setup).toBe(0);
  });

  it("comes before the command of a command stage that waited", () => {
    const log = new TimesLog();
    log.runner().enter("build").step().at(20).command().at(50);
    log.waited("command", 20).commandEnded(30, "success").step();
    expect(shownByAttempt(timesOf(log))["build #1/1"]).toEqual([
      "machine-wait 0 20",
      "checks 20 30",
    ]);
  });

  it("is what a task without a runner does, and a gate or the forge is not", () => {
    const log = new TimesLog();
    log.at(0).step().at(30).runner().enter("wait_for_ci").step();
    log.command().at(32).commandEnded(2, "retry").askAgain(62).step();
    // Its runner is off while it waits, and again after the second look.
    log.at(33).stopped().at(62).runner().command().at(64);
    log.commandEnded(2, "retry").askAgain(94).step().stopped();
    log.at(94).runner().command().at(95).commandEnded(1, "success").step();
    log.at(96).gate().step().stopped().at(396).answered();
    log.at(400).runner().step();
    expect(shownByAttempt(timesOf(log))).toEqual({
      "-": ["machine-wait 0 30"],
      "wait_for_ci #1/1": [
        "forge-wait 30 64",
        "checks 94 1",
        "setup 95 1",
        "approval 96 300",
        "machine-wait 396 4",
      ],
    });
  });
});

/** A task whose agent is done after ten seconds and whose check comes next. */
function checking(): TimesLog {
  const log = new TimesLog();
  log.runner().enter("implement").turn().at(10).returned(10, []);
  return log.step(checksOf("implement"));
}

const landing = () => new TimesLog().runner().enter("land").step();

describe("a task that goes on", () => {
  it("ends in the check that runs now, which has no end", () => {
    const live: LiveWork = {
      since: now(0),
      waits: [{ start: now(11), end: now(40) }],
      check: { since: now(40) },
    };
    const times = timesOf(checking(), { now: now(100), live });
    expect(shownByAttempt(times)["implement #1/1"]).toEqual([
      "thinking 0 10",
      "setup 10 1",
      "machine-wait 11 29",
      "checks 40 ...",
    ]);
    expect(times.reportedAt).toBe(at(100));
    // Begun in the very moment of the read, it is there all the same.
    const begins: LiveWork = { waits: [], check: { since: now(12) } };
    const early = timesOf(checking(), { now: now(12), live: begins });
    expect(shownByAttempt(early)["implement #1/1"]?.at(-1)).toBe(
      "checks 12 ...",
    );
  });

  it("ends in the wait of a check that has no place yet", () => {
    const live: LiveWork = { waits: [{ start: now(10) }], check: {} };
    const times = timesOf(checking(), { now: now(100), live });
    expect(shownByAttempt(times)["implement #1/1"]).toEqual([
      "thinking 0 10",
      "machine-wait 10 ...",
    ]);
  });

  it("ends in the command its agent runs now, or in the wait of that command", () => {
    const log = new TimesLog();
    log.runner().enter("implement").turn();
    const running = {
      sessionKey: "t/s",
      startedEvent: log.events.at(-1)?.id ?? "",
      toolCalls: [ran("npm test", 10)],
    };
    const works = { now: now(60), live: { waits: [] }, running };
    expect(shownByAttempt(timesOf(log, works))["implement #1/1"]).toEqual([
      "thinking 0 10",
      "commands 10 ...",
    ]);
    const waits = { ...works, live: { waits: [{ start: now(12) }] } };
    expect(shownByAttempt(timesOf(log, waits))["implement #1/1"]).toEqual([
      "thinking 0 10",
      "commands 10 2",
      "machine-wait 12 ...",
    ]);
  });

  it("waits for the forge, for a person or for a runner while none has it", () => {
    const last = (log: TimesLog) =>
      shownByAttempt(timesOf(log, { now: now(100) }))["land #1/1"]?.at(-1);
    const asks = landing().command().at(1).commandEnded(1, "retry");
    expect(last(asks.askAgain(31).step().at(2).stopped())).toBe(
      "forge-wait 0 ...",
    );
    expect(last(landing().at(5).gate().step().stopped())).toBe(
      "approval 5 ...",
    );
    expect(last(landing().at(5).stopped())).toBe("machine-wait 5 ...");
  });

  it("is not a task that has ended: it is counted to its last event at any time", () => {
    const log = checking().at(20).write("task.completed", { result: null });
    log.at(21).stopped();
    const times = timesOf(log, { now: now(9000) });
    expect(times.reportedAt).toBeUndefined();
    expect(times).toEqual(timesOf(log));
    expect(times.task.wallMs).toBe(21_000);
  });

  it("goes on when the task is opened again, and what lies between was a wait for a person", () => {
    const log = checking().at(20).write("task.completed", { result: null });
    log.at(21).stopped().at(100);
    reopened(log).at(105).runner().enter("implement", 2).at(106).turn();
    log.at(116).returned(10, []).step();
    const times = timesOf(log);
    expect(times.task.wallMs).toBe(116_000);
    expect(times.task.kinds.approval).toBe(79_000);
    expect(shownByAttempt(times)["implement #2/1"]).toEqual([
      "setup 105 1",
      "thinking 106 10",
    ]);
  });
});

describe("a record that does not say more", () => {
  it("leaves the time of a turn as the agent's, and guesses no split", () => {
    const log = new TimesLog();
    log.runner().enter("implement").at(2).turn().at(62).returned(60).step();
    const times = timesOf(log);
    expect(shownByAttempt(times)["implement #1/1"]).toEqual([
      "setup 0 2",
      "agent 2 60",
    ]);
    expect(times.task.kinds).toMatchObject({ thinking: 0, commands: 0 });
  });

  it("does so too when the turn is not stored with the task", () => {
    const log = new TimesLog();
    log.runner().enter("implement").turn().at(60);
    log.returned(60, [ran("npm test", 10, 20)]);
    const times = taskTimes(log.events, []);
    expectWhole(times);
    expect(shownByAttempt(times)["implement #1/1"]).toEqual(["agent 0 60"]);
  });
});

// ---------------------------------------------------------------------------
// Any order of events
// ---------------------------------------------------------------------------

/** What each does to the log, at `second`, when it took that long. */
const WRITES = {
  runner: (log) => log.runner(),
  stopped: (log) => log.stopped(),
  takeover: (log) =>
    log.write("runner.started", {
      runner: "r2",
      takeover: { previousRunner: "r" },
    }),
  enter: (log, _, took) => log.enter(took % 2 ? "implement" : "review", took),
  back: (log, _, took) =>
    log.write("stage.ended", { visit: took, headCommit: null }),
  step: (log) => log.step(),
  checks: (log) => log.step(checksOf("implement")),
  turn: (log) => log.turn(1),
  again: (log) => log.turn(2),
  returned: (log, second, took) =>
    log.returned(took, [
      ran("a", second - took, second - took / 2),
      ran("b", second - took / 4, second + 5),
    ]),
  untimed: (log, _, took) => log.returned(took),
  error: (log) => log.write("error", { during: "turn", message: "it broke" }),
  exec: (log, second, took) => log.waited("exec", took, second - took - 3),
  check: (log, _, took) => log.check(took),
  waited: (log, _, took) => log.waited("check", took),
  command: (log) => log.command(),
  ended: (log, _, took) => log.commandEnded(took, "success"),
  retry: (log, second, took) =>
    log.commandEnded(took, "retry").askAgain(second + 30),
  gate: (log) => log.gate(),
  answered: (log) => log.answered(),
  over: (log) => log.write("task.completed", { result: null }),
  retried: (log) =>
    log.write("task.retried", {
      by: "human",
      channel: "cli",
      previousFailure: "",
      position: { stack: [], phase: { kind: "done" } },
    }),
  reopened,
} satisfies Record<
  string,
  (log: TimesLog, second: number, took: number) => TimesLog
>;

/** How many seconds after the event before it (a clock can be set back), how long, and what. */
const happening = fc.record({
  after: fc.integer({ min: -3, max: 20 }),
  took: fc.integer({ min: 0, max: 40 }),
  write: fc.constantFrom(...Object.values(WRITES)),
});

const moment = fc.integer({ min: -10, max: 400 }).map(now);

const live = fc.record(
  {
    waits: fc.array(
      fc.record({ start: moment, end: moment }, { requiredKeys: ["start"] }),
      { maxLength: 3 },
    ),
    since: moment,
    check: fc.record({ since: moment }, { requiredKeys: [] }),
  },
  { requiredKeys: ["waits"] },
);

describe("the stretches of any log", () => {
  it("do not overlap, leave nothing out and add up, for every order of events and every moment", async () => {
    await fc.assert(
      fc.property(
        fc.array(happening, { maxLength: 25 }),
        fc.record({ now: moment, live }, { requiredKeys: [] }),
        (happenings, options: TimesOptions) => {
          const log = new TimesLog().at(0).step();
          let second = 0;
          for (const { after, took, write } of happenings) {
            second += after;
            write(log.at(second), second, took);
          }
          const open = log.events.findLast((e) => e.type === "turn.started");
          const running = {
            sessionKey: "t/s",
            startedEvent: open?.id ?? "",
            toolCalls: [ran("now", 5)],
          };
          timesOf(log, { ...options, running });
        },
      ),
      { seed: 20261225, numRuns: 500 },
    );
  });
});
