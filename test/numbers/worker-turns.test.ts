/**
 * What each worker's own turns were and cost (docs/ui.md, "The numbers of a range"), beside the
 * split by worker, which puts a whole task under the worker of its last stage turn.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  emptyTaskSpend,
  foldTaskSpend,
  NUMBER_DEFINITIONS,
  numbersReport,
  taskNumbers,
  workerTurns,
  type NumbersEvent,
} from "../../src/numbers/index.js";

const RANGE = {
  from: Date.parse("2026-03-01T00:00:00Z"),
  to: Date.parse("2026-03-02T00:00:00Z"),
};

type Turn = readonly [
  worker: string | undefined,
  usage: Record<string, number>,
  other?: { kind?: string; durationMs?: number; time?: string },
];

const ended = (status: string): NumbersEvent => ({
  type: "step.committed",
  time: "2026-03-01T11:00:00Z",
  taskId: "",
  payload: { status },
});

/** The log of one task: its turns, and how it ended where it did. */
const log = (
  taskId: string,
  turns: readonly Turn[],
  status?: string,
): NumbersEvent[] =>
  [
    { type: "task.created", time: "2026-03-01T10:00:00Z", taskId },
    ...turns.map(
      ([worker, usage, { kind = "stage", durationMs, time } = {}]) => ({
        type: "turn.completed",
        time: time ?? "2026-03-01T10:30:00Z",
        taskId,
        ...(worker !== undefined && { worker }),
        payload: { kind, usage, durationMs },
      }),
    ),
    ...(status === undefined ? [] : [ended(status)]),
  ].map((event) => ({ ...event, taskId }));

const spendOf = (events: NumbersEvent[]) =>
  events.reduce(foldTaskSpend, emptyTaskSpend(events[0]?.taskId ?? ""));

const own = (logs: NumbersEvent[][]) => workerTurns(logs.map(spendOf), RANGE);

describe("a worker's own turns", () => {
  const logs = [
    log(
      "t-1",
      [
        ["implementer", { costUsd: 7 }, { durationMs: 60_000 }],
        ["reviewer", { costUsd: 1.8 }],
        ["implementer", { costUsd: 1 }, { durationMs: 30_000 }],
        ["reporter", { costUsd: 0.2 }],
      ],
      "completed",
    ),
    log(
      "t-2",
      [
        ["implementer", { costUsd: 4 }],
        ["reviewer", { costUsd: 0.2 }],
        ["reporter", { costUsd: 0.1 }],
      ],
      "failed",
    ),
    // Still running: its worker has worked on it all the same.
    log("t-3", [
      ["implementer", { costUsd: 3 }],
      ["reporter", { costUsd: 0.3 }],
    ]),
  ];

  it("counts the tasks a worker took a turn in, finished or not, and the cost of its turns alone", () => {
    const found = own(logs);
    expect(
      found.map(({ worker, tasks, turns, each }) => [
        worker,
        tasks,
        turns,
        each,
      ]),
    ).toEqual([
      ["implementer", ["t-1", "t-2", "t-3"], 4, 5],
      // The task of $10 cost the reporter $0.20 of it.
      ["reporter", ["t-1", "t-2", "t-3"], 3, 0.2],
      ["reviewer", ["t-1", "t-2"], 2, 1],
    ]);
    expect(found[0]?.cost.usd).toBe(15);
    expect(found[0]?.agentTime).toEqual({
      ms: 90_000,
      toolMs: null,
      turns: 4,
      notRecorded: 2,
    });
  });

  it("leaves the split by worker as it is: a whole task under the worker of its last stage turn", () => {
    const tasks = logs.map((events) =>
      taskNumbers(events[0]?.taskId ?? "", events),
    );
    const { groups } = numbersReport(tasks, { split: "worker" });
    expect(groups.map(({ key, tasks: of, cost }) => [key, of, cost.sum.value]))
      // The two that ended, and what the completed one cost altogether.
      .toEqual([["reporter", 2, 10]]);
  });

  it("is defined in the numbers' answer, and in the document word for word", () => {
    const doc = readFileSync(
      new URL("../../docs/ui.md", import.meta.url),
      "utf8",
    );
    for (const key of ["workerTurns", "workerTurnsCost"] as const)
      expect(doc).toContain(`| ${NUMBER_DEFINITIONS[key]} |`);
  });

  it("keeps an estimate apart and counts the turns that reported nothing", () => {
    const [mixed, estimated, none] = own([
      log("t-1", [
        ["a", { costUsd: 1 }],
        ["a", {}],
        ["b", { estimatedCostUsd: 0.5 }],
        ["c", {}],
      ]),
      log("t-2", [["a", { estimatedCostUsd: 9 }]]),
    ]);
    expect(mixed).toMatchObject({
      each: 0.5,
      estimatedEach: 4.5,
      cost: { usd: 1, estimated: 1, notReported: 1 },
    });
    expect(estimated).toMatchObject({ each: null, estimatedEach: 0.5 });
    expect(none).toMatchObject({ each: null, estimatedEach: null, turns: 1 });
  });

  it("counts the turns of edges and gates, and none of a judge, of nobody or outside the range", () => {
    const found = own([
      log("t-1", [
        ["foreman", { costUsd: 0.1 }, { kind: "edge" }],
        ["foreman", { costUsd: 0.1 }, { kind: "gate" }],
        ["scorer", { costUsd: 5 }, { kind: "judge" }],
        [undefined, { costUsd: 5 }],
        ["foreman", { costUsd: 5 }, { time: "2026-02-28T23:59:59Z" }],
      ]),
    ]);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ worker: "foreman", turns: 2, each: 0.2 });
  });
});
