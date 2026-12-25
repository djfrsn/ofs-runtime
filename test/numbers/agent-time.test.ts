/** How long the agents worked: of a task, of a range, and the line `ofs show` prints. */
import { describe, expect, it } from "vitest";
import {
  agentTimeOf,
  agentTimeText,
  emptyAgentTime,
} from "../../src/model/agent-time.js";
import {
  emptyTaskSpend,
  foldTaskSpend,
  spendReport,
  taskFacts,
  turnTimeOf,
  type NumbersEvent,
  type SpendTask,
} from "../../src/numbers/index.js";

const MINUTE = 60_000;
const at = (day: number, hour = 12) => Date.UTC(2026, 2, day, hour);

interface Timed {
  durationMs?: number;
  toolMs?: number;
  stage?: string;
  kind?: string;
}

const turn = (
  time: number,
  { stage, kind = "stage", ...times }: Timed,
): NumbersEvent => ({
  type: "turn.completed",
  time: new Date(time).toISOString(),
  payload: { kind, visit: 1, ...times },
  ...(stage !== undefined && { stage }),
});

function task(
  id: string,
  events: NumbersEvent[],
  ended?: SpendTask["ended"],
): SpendTask {
  const spend = emptyTaskSpend(id);
  for (const one of events) foldTaskSpend(spend, one);
  return { spend, visits: {}, ...(ended !== undefined && { ended }) };
}

const NOW = at(8, 15);
const WEEK = {
  range: { from: at(2, 0), to: NOW },
  now: NOW,
  offsetMinutes: 0,
};

/** One completed with a judge's turn, one failed, one open; each has turns in the week. */
const TASKS = [
  task(
    "a",
    [
      // Before the range: of the task, and not of the week.
      turn(at(1), { durationMs: 7000, toolMs: 7000, stage: "build" }),
      turn(at(3), { durationMs: 1000, toolMs: 400, stage: "build" }),
      turn(at(3, 13), { durationMs: 200, toolMs: 0, kind: "judge" }),
    ],
    { status: "completed", at: at(3, 13) },
  ),
  task(
    "b",
    [turn(at(3, 14), { durationMs: 3000, toolMs: 600, stage: "review" })],
    { status: "failed", at: at(3, 15) },
  ),
  task("c", [turn(at(5), { durationMs: 5000, toolMs: 1500, stage: "build" })]),
];

describe("the agents' time of a range", () => {
  it("sums the turns of the range, whatever became of their task, judge turns included", () => {
    const { agentTime, completed } = spendReport(TASKS, WEEK);
    expect(agentTime).toMatchObject({
      ms: 1000 + 200 + 3000 + 5000,
      toolMs: 400 + 0 + 600 + 1500,
      turns: 4,
      notRecorded: 0,
      // The 3rd and the 5th of March.
      days: 2,
    });
    expect(completed.tasks).toEqual(["a"]);
  });

  it("gives it by stage, the most time first, and the turns without a stage apart", () => {
    const { byStage } = spendReport(TASKS, WEEK).agentTime;
    expect(
      byStage.map(({ stage, ms, toolMs, turns }) => [stage, ms, toolMs, turns]),
    ).toEqual([
      ["build", 6000, 1900, 2],
      ["review", 3000, 600, 1],
      [null, 200, 0, 1],
    ]);
  });

  it("counts a day where the server is", () => {
    const late = task(
      "t",
      [at(3, 22), at(4, 1), at(4, 12)].map((time) =>
        turn(time, { durationMs: 1 }),
      ),
    );
    const days = (offsetMinutes: number) =>
      spendReport([late], { ...WEEK, offsetMinutes }).agentTime.days;
    expect(days(0)).toBe(2);
    // Three hours east, all three returned on the 4th.
    expect(days(180)).toBe(1);
  });

  it("leaves a turn without a recorded time out, and says that there is one", () => {
    const old = task("o", [
      turn(at(4), { stage: "build" }),
      turn(at(4, 13), { durationMs: 1000, stage: "build" }),
    ]);
    const time = { ms: 1000, toolMs: null, turns: 2, notRecorded: 1 };
    expect(spendReport([old], WEEK).agentTime).toEqual({
      ...time,
      days: 1,
      byStage: [{ stage: "build", ...time }],
    });
    expect(spendReport([], WEEK).agentTime).toEqual({
      ...emptyAgentTime(),
      days: 0,
      byStage: [],
    });
  });

  it("leaves the hours for each merged pull request as they were: the merged tasks' own, over all their turns", () => {
    const merged = task(
      "m",
      [
        turn(at(1), { durationMs: 7000 }),
        turn(at(3), { durationMs: 1000 }),
        turn(at(3), {}),
        {
          type: "output.accepted",
          time: new Date(at(3)).toISOString(),
          payload: { outputs: { result: "merged" } },
        },
      ],
      { status: "completed", at: at(3, 13) },
    );
    expect(spendReport([...TASKS, merged], WEEK).merged).toMatchObject({
      tasks: ["m"],
      agentMs: 8000,
      agentMsEach: 8000,
    });
  });
});

describe("the agents' time of a task", () => {
  it("is folded into its facts, the turn without a time counted apart", () => {
    expect(taskFacts("t", []).agentTime).toEqual(emptyAgentTime());
    expect(
      taskFacts("t", [
        turn(at(3), { durationMs: 1000, toolMs: 300 }),
        turn(at(3), { durationMs: 2000, toolMs: 0 }),
        turn(at(3), {}),
        turn(at(3), { durationMs: 500, kind: "judge" }),
      ]).agentTime,
    ).toEqual({ ms: 3500, toolMs: 300, turns: 4, notRecorded: 1 });
  });

  it("reads a value that is no length as none, and gives the tools no more than the turn", () => {
    expect(turnTimeOf({ durationMs: -1, toolMs: "long" })).toEqual({});
    expect(agentTimeOf([{ durationMs: 10, toolMs: 25 }]).toolMs).toBe(10);
  });

  it("is said in minutes under an hour and in hours with one decimal above", () => {
    const ended = { ms: 192 * MINUTE, ended: true };
    const time = { ms: 84 * MINUTE, toolMs: 38 * MINUTE, turns: 5 };
    expect(agentTimeText({ ...time, notRecorded: 0 }, ended)).toBe(
      "1.4h over 5 turns, 38m of it in tool calls; 3.2h from start to end",
    );
    expect(
      agentTimeText(
        { ...time, toolMs: null, notRecorded: 1 },
        { ms: 12 * MINUTE, ended: false },
      ),
    ).toBe("1.4h over 4 turns; 1 turn recorded no time; 12m from start to now");
    expect(
      agentTimeText({ ms: MINUTE, toolMs: 0, turns: 1, notRecorded: 0 }, ended),
    ).toBe("1m over 1 turn, none of it in tool calls; 3.2h from start to end");
    expect(
      agentTimeText({ ...emptyAgentTime(), turns: 2, notRecorded: 2 }, ended),
    ).toBe("not recorded (2 turns); 3.2h from start to end");
    // Half a tenth goes up, as on the page: 69 minutes are 1.15 hours.
    expect(
      agentTimeText(
        { ms: 69 * MINUTE, toolMs: null, turns: 1, notRecorded: 0 },
        ended,
      ),
    ).toBe("1.2h over 1 turn; 3.2h from start to end");
  });
});
