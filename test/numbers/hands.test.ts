/**
 * How often the factory needed a hand: what counts as one, what is a change of mind or a note
 * instead, the share done autonomously, the mean work between interrupts, and the same by day.
 */
import { describe, expect, it } from "vitest";
import { INTERVENTION_KINDS } from "../../src/exec/event-payloads.js";
import {
  numbersReport,
  rangeOf,
  REPORT_EVENT_TYPES,
  taskNumbers,
  type NumbersEvent,
  type TaskNumbers,
} from "../../src/numbers/index.js";

const END = "2026-03-01T12:00:00Z";
const AT = "2026-03-01T11:00:00Z";
const PERSON = { by: "human", channel: "cli", interactive: true };

/** The fields of a payload these events carry. */
type Payload = Record<string, string | boolean | string[] | { in: string }>;

const ev = (
  type: string,
  payload: Payload = {},
  extra: Partial<NumbersEvent> = {},
): NumbersEvent => ({ type, time: AT, taskId: "t-1", payload, ...extra });

const intervened = (kind: string) =>
  ev("task.intervened", { ...PERSON, kind, text: "why" });
const retried = ev("task.retried", PERSON);
const message = ev("message.sent", { ...PERSON, to: "implementer" });

/** A gate that opened in a mode and was answered. */
const answered = (mode: string, gate: string, choice: string) => [
  ev("gate.opened", { gateId: `g-${gate}`, gate, mode }, { stage: "review" }),
  ev("gate.answered", { ...PERSON, gateId: `g-${gate}`, gate, choice }),
];
const edge = (kickback: boolean, ...gates: string[]) =>
  ev("edge.chosen", {
    from: "review",
    kickback,
    afterGates: gates.map((gate) => `review/${gate}`),
  });

function ended(
  id: string,
  status: "completed" | "failed" | "cancelled",
  events: readonly NumbersEvent[] = [],
  time = END,
): TaskNumbers {
  return taskNumbers(id, [
    { type: "task.created", time: "2026-03-01T10:00:00Z", taskId: id },
    ...events,
    { type: "step.committed", time, taskId: id, payload: { status } },
  ]);
}

const totalOf = (...tasks: TaskNumbers[]) => numbersReport(tasks).total;
/** The hands, changes of mind and notes of one completed task, and whether it is autonomous. */
function countsOf(...events: NumbersEvent[]) {
  const total = totalOf(ended("t-1", "completed", events));
  return {
    hands: total.hands.count.value,
    minds: total.changesOfMind.count.value,
    notes: total.notes.count.value,
    clean: total.clean.share.value === 1,
  };
}

describe("a range of ten tasks that ended", () => {
  const tasks = [
    ...[1, 2, 3, 4, 5, 6].map((n) => ended(`t-ok-${n}`, "completed")),
    ended("t-retried", "completed", [retried]),
    ended("t-rerun", "completed", [intervened("rerun")]),
    ended("t-bad-1", "failed"),
    ended("t-bad-2", "failed"),
  ];

  it("has 0.6 done autonomously, hands on 2 tasks and 2.5 tasks between interrupts", () => {
    const total = totalOf(...tasks);
    expect(total.clean.share.value).toBe(0.6);
    expect(total.clean.of).toBe(10);
    expect(total.hands).toEqual({
      count: { value: 2, tasks: ["t-rerun", "t-retried"] },
      mean: 0.2,
    });
    expect(total.workBetweenInterrupts).toEqual({
      mean: {
        value: 2.5,
        tasks: ["t-bad-1", "t-bad-2", "t-rerun", "t-retried"],
      },
      failed: { value: 2, tasks: ["t-bad-1", "t-bad-2"] },
      assisted: { value: 2, tasks: ["t-rerun", "t-retried"] },
    });
  });

  // A check of a merged change is no change: a check, and what it returns, move nothing.
  it("is as much done autonomously with checks of merged changes among them", () => {
    const asked = [ev("qa.asked")];
    const { total, days } = numbersReport([
      ...tasks,
      ended("t-check-1", "completed", asked),
      ended("t-check-2", "failed", asked),
    ]);
    expect(total.tasks).toBe(12);
    expect(total.clean.share.value).toBe(0.6);
    expect(total.clean.of).toBe(10);
    expect(days[0]).toMatchObject({ tasks: 12, clean: 0.6, cleanWeek: 0.6 });
  });

  it("has the same numbers on the day they ended", () => {
    expect(numbersReport(tasks).days).toEqual([
      {
        day: "2026-03-01",
        tasks: 10,
        completed: 8,
        failed: 2,
        cancelled: 0,
        withHand: 2,
        hands: 2,
        changesOfMind: 0,
        clean: 0.6,
        cleanWeek: 0.6,
        workBetweenInterrupts: 2.5,
      },
    ]);
  });
});

describe("mean work between interrupts", () => {
  it("is null with no failed task and no hand, a cancelled task included", () => {
    const { workBetweenInterrupts } = totalOf(
      ended("t-1", "completed", [message]),
      ended("t-2", "cancelled", [ev("task.cancelled", PERSON)]),
    );
    expect(workBetweenInterrupts.mean).toEqual({ value: null, tasks: [] });
    expect(workBetweenInterrupts.failed.value).toBe(0);
    expect(workBetweenInterrupts.assisted.value).toBe(0);
  });

  it("counts a failed task with hands, and a task with several, as one interrupt each", () => {
    const { workBetweenInterrupts } = totalOf(
      ended("t-1", "failed", [retried, retried]),
      ended("t-2", "completed", [retried, intervened("push")]),
      ended("t-3", "completed"),
    );
    expect(workBetweenInterrupts.mean.value).toBe(1.5);
  });
});

describe("an act the runtime noticed and somebody told as well", () => {
  const seen = (kind: string) =>
    ev("task.intervened", {
      by: "runtime",
      channel: "runtime",
      kind,
      text: "found",
      noticed: { in: "remote" },
    });

  it("is one hand, whichever came first, and never none", () => {
    const one = { hands: 1, minds: 0, notes: 0, clean: false };
    for (const kind of ["push", "merge"]) {
      expect(countsOf(seen(kind))).toEqual(one);
      expect(countsOf(seen(kind), intervened(kind))).toEqual(one);
      expect(countsOf(intervened(kind), seen(kind))).toEqual(one);
    }
    // Commits made in the worktree are noticed as a push, and may be told as an edit of it.
    expect(countsOf(intervened("worktree"), seen("push"))).toEqual(one);
    // By kind it is there once too, so that the kinds add up to the hands.
    const both = [seen("push"), intervened("push")];
    expect(ended("t-1", "completed", both).handKinds).toEqual({ push: 1 });
  });

  it("leaves every act the other side does not hold counted", () => {
    const [push, told] = [seen("push"), intervened("push")];
    expect(countsOf(push, push, told).hands).toBe(2);
    expect(countsOf(told, push, told).hands).toBe(2);
    expect(countsOf(push, intervened("merge")).hands).toBe(2);
    expect(countsOf(push, intervened("rerun")).hands).toBe(2);
    expect(countsOf(told, intervened("worktree")).hands).toBe(2);
  });
});

describe("a hand", () => {
  it("is an answer at a limit, whatever the gate is called, and no answer at another gate", () => {
    const hand = { hands: 1, minds: 0, notes: 0, clean: false };
    const none = { hands: 0, minds: 0, notes: 0, clean: true };
    expect(countsOf(...answered("limit", "visit-limit", "again"))).toEqual(
      hand,
    );
    expect(countsOf(...answered("limit", "other-limit", "accept"))).toEqual(
      hand,
    );
    expect(
      countsOf(...answered("completion", "ship", "ship"), edge(false, "ship")),
    ).toEqual(none);
    expect(countsOf(...answered("requested", "ask", "yes"))).toEqual(none);
  });

  it("is an intervention of every kind but a note, and of no kind this version does not know", () => {
    for (const kind of INTERVENTION_KINDS) {
      const note = kind === "note";
      expect(countsOf(intervened(kind)), kind).toEqual({
        hands: note ? 0 : 1,
        minds: 0,
        notes: note ? 1 : 0,
        clean: note,
      });
    }
    expect(countsOf(intervened("teleport")).hands).toBe(0);
  });

  it("is a resolution by a person, and not one by the runtime", () => {
    const resolved = (payload: Payload) =>
      totalOf(
        taskNumbers("t-1", [
          ev("step.committed", { status: "failed" }),
          ev("task.resolved", { note: "in main", ...payload }),
        ]),
      );
    expect(resolved(PERSON).hands.count.value).toBe(1);
    const found = resolved({ by: "runtime", channel: "runtime" });
    expect(found.hands.count.value).toBe(0);
    expect(found.failedResolved.value).toBe(1);
  });

  it("is a delegate's retry and resolution, and its cancel a change of mind, exactly as a person's", () => {
    const delegate = { ...PERSON, by: "delegate", delegate: "night", for: "a" };
    const counted = (who: Payload) => [
      totalOf(ended("t-1", "completed", [ev("task.retried", who)])),
      totalOf(ended("t-1", "failed", [ev("task.resolved", who)])),
      totalOf(ended("t-1", "cancelled", [ev("task.cancelled", who)])),
    ];
    const [retry, resolve, cancel] = counted(delegate);
    expect(retry?.hands.count.value).toBe(1);
    expect(resolve?.hands.count.value).toBe(1);
    expect(cancel?.changesOfMind.count.value).toBe(1);
    expect(counted(delegate)).toEqual(counted(PERSON));
  });
});

describe("a change of mind", () => {
  it("is a rework at a declared gate and a message, which leave the task done autonomously", () => {
    expect(
      countsOf(
        ...answered("completion", "ship", "rework"),
        edge(true, "ship"),
        message,
      ),
    ).toEqual({ hands: 0, minds: 2, notes: 0, clean: true });
  });

  it("is not the way back a stage chose itself after its question was answered", () => {
    const back = [...answered("requested", "ask", "yes"), edge(true, "ask")];
    expect(countsOf(...back)).toMatchObject({ minds: 0, clean: true });
    // With an answer at a declared gate as well, that answer sent it back.
    expect(
      countsOf(
        ...answered("requested", "ask", "yes"),
        ...answered("completion", "ship", "rework"),
        edge(true, "ask", "ship"),
      ).minds,
    ).toBe(1);
  });

  it("is a cancel by a person, and not one by the runtime", () => {
    const cancelled = (by: string) =>
      totalOf(taskNumbers("t-1", [ev("task.cancelled", { by })])).changesOfMind
        .count.value;
    expect(cancelled("human")).toBe(1);
    expect(cancelled("runtime")).toBe(0);
  });
});

describe("the acts by kind", () => {
  const { handKinds, mindKinds, hands, changesOfMind } = totalOf(
    ended("t-1", "completed", [
      retried,
      retried,
      ...answered("limit", "visit-limit", "again"),
      intervened("merge"),
      intervened("note"),
      message,
    ]),
    ended("t-2", "completed", [
      retried,
      ...answered("completion", "ship", "rework"),
      edge(true, "ship"),
      message,
    ]),
    ended("t-3", "cancelled", [ev("task.cancelled", PERSON)]),
  );

  it("has each kind of hand with its tasks, most first, adding up to the hands", () => {
    expect(handKinds).toEqual([
      { name: "retried", value: 3, tasks: ["t-1", "t-2"] },
      { name: "limit", value: 1, tasks: ["t-1"] },
      { name: "merge", value: 1, tasks: ["t-1"] },
    ]);
    expect(hands.count.value).toBe(5);
  });

  it("has each kind of change of mind the same way", () => {
    expect(mindKinds).toEqual([
      { name: "message", value: 2, tasks: ["t-1", "t-2"] },
      { name: "cancelled", value: 1, tasks: ["t-3"] },
      { name: "rework", value: 1, tasks: ["t-2"] },
    ]);
    expect(changesOfMind.count.value).toBe(4);
  });
});

describe("the numbers by day", () => {
  const now = Date.parse("2026-03-08T15:00:00Z");
  const tasks = [
    ended("t-1", "completed", [], "2026-03-02T00:00:00Z"),
    ended("t-2", "completed", [message, message], "2026-03-04T23:59:59Z"),
    ended("t-3", "failed", [], "2026-03-04T08:00:00Z"),
    ended("t-4", "cancelled", [], "2026-03-08T10:00:00Z"),
  ];

  it("has a point for each day of the range, with nulls where no task ended", () => {
    const { days } = numbersReport(tasks, { range: rangeOf("7d", now) });
    expect(days).toHaveLength(7);
    expect(
      days.map((d) => [d.day, d.tasks, d.clean, d.workBetweenInterrupts]),
    ).toEqual([
      ["2026-03-02", 1, 1, null],
      ["2026-03-03", 0, null, null],
      ["2026-03-04", 2, 0.5, 2],
      ["2026-03-05", 0, null, null],
      ["2026-03-06", 0, null, null],
      ["2026-03-07", 0, null, null],
      ["2026-03-08", 1, 0, null],
    ]);
    expect(days[2]).toMatchObject({
      completed: 1,
      failed: 1,
      withHand: 0,
      changesOfMind: 2,
    });
    expect(days[6]?.cancelled).toBe(1);
  });

  it("has the share of the seven days that end with each day, the days before the range included", () => {
    const early = [
      // Six days before the first day of the range, and seven: only the first is looked back at.
      ended("t-6", "failed", [], "2026-02-24T12:00:00Z"),
      ended("t-7", "failed", [], "2026-02-23T12:00:00Z"),
    ];
    const range = rangeOf("7d", now);
    const { days } = numbersReport([...tasks, ...early], { range });
    expect(days.map((d) => d.cleanWeek)).toEqual([
      1 / 2,
      1,
      2 / 3,
      2 / 3,
      2 / 3,
      2 / 3,
      2 / 4,
    ]);
    // The range's own numbers do not hold them.
    expect(days.reduce((sum, d) => sum + d.tasks, 0)).toBe(4);
  });

  it("counts the hands of a day, and not only the tasks that had one", () => {
    const two = ended("t-8", "completed", [retried, retried]);
    const [day] = numbersReport([two]).days;
    expect(day).toMatchObject({ withHand: 1, hands: 2 });
  });

  it("holds every task of the range once where local midnight is not midnight in UTC", () => {
    // Two hours east of UTC the seven days begin at 22:00 the day before: eight UTC days.
    const early = ended("t-5", "completed", [], "2026-03-01T22:30:00Z");
    const range = rangeOf("7d", now, 120);
    const report = numbersReport([...tasks, early], { range });
    expect(report.days.map((d) => d.day)).toHaveLength(8);
    expect(report.days[0]).toMatchObject({ day: "2026-03-01", tasks: 1 });
    expect(report.days.reduce((sum, d) => sum + d.tasks, 0)).toBe(report.tasks);
  });

  it("starts all time on the day the first task ended, and has no point when none did", () => {
    const range = rangeOf("all", now);
    const { days } = numbersReport(tasks.slice(1), { range });
    expect(days[0]?.day).toBe("2026-03-04");
    expect(days.at(-1)?.day).toBe("2026-03-08");
    expect(numbersReport([], { range }).days).toEqual([]);
  });
});

it("asks a reader for every event type it counts", () => {
  expect(REPORT_EVENT_TYPES).toEqual(
    expect.arrayContaining(["task.intervened", "message.sent"]),
  );
});
