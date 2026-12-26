/**
 * What the stress scenarios decide with (stress/lib/): a scenario is only as good as its judge, and
 * a judge that finds nothing looks the same as a runtime with no fault.
 */
import { describe, expect, it } from "vitest";
import {
  askedProblems,
  commandProblems,
  mostAtOnce,
  runsOf,
  taskSpans,
  titleAgainProblems,
  titleLimitProblems,
  turnProblems,
  workSpans,
} from "../../stress/lib/judge.mjs";
import { agentAt, spansOf } from "../../stress/lib/marks.mjs";
import { between, randomFrom } from "../../stress/lib/random.mjs";
import { lastWords } from "../../stress/lib/report.mjs";
import { percentile, readingProblems } from "../../stress/lib/timing.mjs";

const TASK = "t-one";

function turn(type: "turn.started" | "turn.completed", attempt = 1) {
  const payload = { kind: "stage", visit: 1, attempt };
  return { type, taskId: TASK, stage: "implement", payload };
}

const runner = (takeover?: string) => ({
  type: "runner.started",
  taskId: TASK,
  payload: takeover === undefined ? {} : { takeover },
});

function numbers(seed: number): number[] {
  const random = randomFrom(seed);
  return Array.from({ length: 200 }, () => between(random, 3, 7));
}

describe("the numbers of a seed", () => {
  it("are the same for the same seed, others for another, and in their range", () => {
    expect(numbers(5)).toEqual(numbers(5));
    expect(numbers(5)).not.toEqual(numbers(6));
    expect([...new Set(numbers(5))].toSorted()).toEqual([3, 4, 5, 6, 7]);
  });
});

describe("the most that ran at once", () => {
  const spans = [
    { from: 0, to: 10, units: 1 },
    { from: 5, to: 15, units: 3 },
    { from: 10, to: 20, units: 1 },
    { from: 6, to: undefined, units: 9 },
  ];

  it("counts by weight, takes an end before a begin, and leaves out a span with no end", () => {
    expect(mostAtOnce(spans)).toEqual({ most: 2, at: 5 });
    expect(mostAtOnce(spans, ({ units }) => units)).toEqual({ most: 4, at: 5 });
    expect(mostAtOnce([]).most).toBe(0);
  });

  it("is read from the marks of processes and from the log of a task", () => {
    const marks = spansOf([
      { at: 1, pid: 7, edge: "begin", what: "check", task: TASK },
      { at: 2, pid: 8, edge: "begin", what: "command", task: TASK },
      { at: 4, pid: 7, edge: "end" },
      { at: 6, pid: 7, edge: "begin", what: "agent", task: TASK },
      { at: 9, pid: 7, edge: "end" },
    ]);
    expect(marks.map(({ what, to }) => [what, to])).toEqual([
      ["check", 4],
      ["command", undefined],
      ["agent", 9],
    ]);
    expect(taskSpans(marks)).toEqual([{ task: TASK, from: 1, to: 9 }]);
    const at = (type: string, ms: number) => ({
      type,
      taskId: TASK,
      time: new Date(ms).toISOString(),
    });
    expect(
      runsOf([
        at("runner.started", 1000),
        at("runner.started", 5000),
        at("runner.stopped", 6000),
      ]),
    ).toEqual([
      { task: TASK, from: 1000 },
      { task: TASK, from: 5000, to: 6000 },
    ]);
  });
});

describe("the turns of a task", () => {
  const started = turn("turn.started");
  const completed = turn("turn.completed");

  it("may be asked again after a crash, before they were done", () => {
    const log = [runner(), started, runner("old"), started, completed];
    expect(turnProblems(TASK, log)).toEqual([]);
    const retry = [turn("turn.started", 2), turn("turn.completed", 2)];
    expect(turnProblems(TASK, [...log, ...retry])).toEqual([]);
  });

  it.each([
    [
      "asked again after it was done",
      [started, completed, runner("old"), started],
    ],
    ["done twice", [started, completed, completed]],
    ["not in the log as done", [started]],
    ["asked 2 times with 0 crashes", [runner(), started, started, completed]],
  ])("are a problem when one was %s", (problem, log) => {
    expect(turnProblems(TASK, log).join("\n")).toContain(problem);
  });
});

describe("the title of a task, written beside its work", () => {
  const home = "/tmp/x/home/factories/title-1a2b3c4d";
  const span = (what: string, from: number, to?: number, by = 1) => ({
    task: TASK,
    what,
    from,
    to,
    runner: by,
  });

  it("is told from the work by the folder its agent runs in", () => {
    const task = "t-abc234";
    expect(agentAt(`${home}/title/${task}`)).toEqual({ what: "title", task });
    for (const work of [task, `${task}/stress-app`, `${task}/title`])
      expect(agentAt(`${home}/workspaces/${work}`)).toEqual({
        what: "agent",
        task,
      });
  });

  it("is the task's own where the scenario runs in the workspace of another task", () => {
    const outer = "/ofs/workspaces/t-outer1/.scratch/ofs-stress/home/factories";
    const task = "t-inner2";
    expect(agentAt(`${outer}/f/title/${task}`)).toEqual({
      what: "title",
      task,
    });
    expect(agentAt(`${outer}/f/workspaces/${task}/stress-app`)).toEqual({
      what: "agent",
      task,
    });
  });

  it("takes no run slot, and leaves the work's own count as it was", () => {
    const spans = [span("title", 0, 9), span("agent", 3, 5)];
    expect(taskSpans(workSpans(spans))).toEqual([
      { task: TASK, from: 3, to: 5 },
    ]);
    const prompts = { agent: ["a", "b"], title: ["c", "d"] };
    expect(askedProblems(TASK, prompts, spans, 2)).toEqual([]);
    // An `ofs run` that ends first leaves the title out.
    expect(askedProblems(TASK, { ...prompts, title: [] }, [], 2)).toEqual([]);
  });

  it.each([
    ["asked 0 times, not 2", undefined, []],
    ["asked 3 times, not 2", { agent: ["a", "b", "c"], title: [] }, []],
    ["asked 1 times, not 2", { agent: ["a"], title: ["b"] }, []],
    [
      "title was asked for 3 times",
      { agent: ["a", "b"], title: ["c", "d", "e"] },
      [],
    ],
    [
      "2 agents wrote its title",
      { agent: ["a", "b"], title: ["c", "d"] },
      // The first was killed: it left no end.
      [span("title", 0), span("title", 3, 4)],
    ],
  ])("is a problem of the task when: %s", (problem, prompts, spans) => {
    expect(askedProblems(TASK, prompts, spans, 2).join("\n")).toContain(
      problem,
    );
  });

  it("is one of two at most that a process has written at once", () => {
    const two = [span("title", 0, 9), span("title", 0, 9)];
    const agents = [span("agent", 0, 9), span("agent", 0, 9)];
    const other = span("title", 0, 9, 2);
    expect(titleLimitProblems([...two, ...agents, other])).toEqual([]);
    expect(titleLimitProblems([...two, span("title", 8, 9)])).toEqual([
      "process 1 had 3 titles written at once, over the limit of 2",
    ]);
  });

  it("is written by one agent of each process that had it, also where runners were killed", () => {
    const killed = [span("title", 0), span("title", 3, 4, 2)];
    const beside = [span("agent", 5, 6, 2), { ...span("title", 5), task: "t" }];
    expect(titleAgainProblems(TASK, [...killed, ...beside])).toEqual([]);
    expect(titleAgainProblems(TASK, [...killed, span("title", 5, 6)])).toEqual([
      `${TASK}: process 1 had its title written by 2 agents, not one`,
    ]);
  });

  it("may be asked for anew after a crash, and never twice in one conversation", () => {
    const done = (sessionKey: string) => ({
      type: "turn.completed",
      taskId: TASK,
      payload: { kind: "title", sessionKey, attempt: 1 },
    });
    expect(turnProblems(TASK, [done("one"), done("two")])).toEqual([]);
    expect(turnProblems(TASK, [done("one"), done("one")])).toEqual([
      `${TASK}: title in one, attempt 1 was done twice`,
    ]);
  });

  it.each([
    ["written", "task.renamed", { writtenBy: { adapter: "mock" } }],
    ["given up", "title.failed", { attempts: 2 }],
  ])(
    "is not asked for again once it was %s, also after a crash",
    (_, type, payload) => {
      const done = (sessionKey: string) => ({
        type: "turn.completed",
        taskId: TASK,
        payload: { kind: "title", sessionKey, attempt: 1 },
      });
      const settled = [done("one"), { type, taskId: TASK, payload }];
      expect(turnProblems(TASK, settled)).toEqual([]);
      expect(
        turnProblems(TASK, [...settled, runner("old"), done("two")]),
      ).toEqual([
        `${TASK}: title in two, attempt 1 was asked after the title was settled`,
      ]);
    },
  );
});

describe("the check and the command of a task", () => {
  const log = [
    { type: "check.ran", payload: {} },
    { type: "command.ended", payload: {} },
  ];
  const check = { task: TASK, what: "check", from: 0, to: 1 };
  const command = { task: TASK, what: "command", from: 2, to: 3 };

  it("ran once each, or once more for each crash", () => {
    expect(commandProblems(TASK, log, [check, command])).toEqual([]);
    const cut = { ...command, to: undefined };
    const crashed = [runner("old"), ...log];
    expect(commandProblems(TASK, crashed, [check, cut, command])).toEqual([]);
  });

  it.each([
    ["holds 0 ends of its check", log.slice(1), [check, command]],
    ["its command never ran to its end", log, [check]],
    ["started 2 times with 0 crashes", log, [check, command, command]],
    [
      "ran twice at the same time",
      log,
      [check, command, { ...command, to: 4 }],
    ],
  ])("are a problem when: %s", (problem, events, spans) => {
    expect(commandProblems(TASK, events, spans).join("\n")).toContain(problem);
  });
});

describe("times against a limit", () => {
  it("go by the 95th percentile, so that one slow read breaks nothing", () => {
    const samples = [...Array.from({ length: 19 }, () => 10), 900];
    expect(percentile(samples, 0.5)).toBe(10);
    const reading = { what: "ofs tasks", samples, limit: 100 };
    expect(readingProblems([reading])).toEqual([]);
    expect(readingProblems([{ ...reading, limit: 9 }])).toEqual([
      "ofs tasks took 10 ms (95th percentile of 20), over the limit of 9 ms",
    ]);
  });
});

describe("the last line of a scenario that broke", () => {
  it("fits what the checker quotes and never loses the seed", () => {
    const settings = { OFS_STRESS_SEED: 5, OFS_STRESS_TASKS: 60 };
    const line = lastWords([`it\nbroke ${"x".repeat(400)}`, "and"], settings);
    expect(line).toHaveLength(300);
    expect(line).toMatch(/^it broke x+\.\.\. \(and 1 more\) \[/);
    expect(line).toMatch(/\[OFS_STRESS_SEED=5 OFS_STRESS_TASKS=60\]$/);
  });
});
