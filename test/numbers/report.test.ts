/**
 * The numbers of the Numbers view: unit cases for each rule, then the exact values of the fixture
 * home. Every number the view shows is asserted here, so no number is computed in the page.
 */
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  finishedCount,
  isPersonAction,
  isRangeKind,
  isSplitKind,
  median,
  NOT_RECORDED,
  NUMBER_DEFINITIONS,
  numbersReport,
  percentile,
  previousRangeOf,
  rangeOf,
  splitKeyOf,
  taskNumbers,
  terminalAt,
  type NumbersEvent,
  type NumbersGroup,
  type TaskNumbers,
} from "../../src/numbers/index.js";
import { ReadHome } from "../../src/runtime/read.js";
import { FIXTURE_NOW } from "../../src/ui/fixture/make-fixture-home.js";
import { FIXTURE_HOOK_MS, makeFixture, type Fixture } from "../ui/helpers.js";

const ev = (
  type: string,
  time: string,
  extra: Partial<NumbersEvent> = {},
): NumbersEvent => ({ type, time, taskId: "t-1", ...extra });
const committed = (status: string, time: string) =>
  ev("step.committed", time, { payload: { status } });

const iso = (n: number) => new Date(n).toISOString();

const cleanOf = (tasks: TaskNumbers[]) => numbersReport(tasks, {}).total.clean;
const shareOf = (t: TaskNumbers) => cleanOf([t]).share.value;

const sums = (groups: NumbersGroup[]) =>
  groups.reduce((n, g) => n + g.tasks, 0);

describe("numbers of the report: unit", () => {
  it("the middle value and the 90th percentile by nearest rank; an empty list has neither", () => {
    expect(median([])).toBeNull();
    expect(median([4])).toBe(4);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(percentile([], 0.9)).toBeNull();
    // ceil(0.9 × 10) = 9: the ninth of ten.
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9);
    expect(percentile([1, 2, 3, 4, 5], 0.9)).toBe(5);
    expect(percentile([7], 0.9)).toBe(7);
  });

  it("a task counts by the time of its last terminal event; one still running counts in no range", () => {
    const base = [
      ev("task.created", "2026-03-01T10:00:00Z"),
      committed("running", "2026-03-01T10:00:05Z"),
    ];
    expect(terminalAt(taskNumbers("t-1", base))).toBeUndefined();
    // Failed, retried, failed again: the last terminal event is the second failure.
    const again = taskNumbers("t-1", [
      ...base,
      committed("failed", "2026-03-01T11:00:00Z"),
      ev("task.retried", "2026-03-02T09:00:00Z"),
      committed("running", "2026-03-02T09:00:01Z"),
      committed("completed", "2026-03-03T09:00:00Z"),
    ]);
    expect(again.status).toBe("completed");
    expect(new Date(terminalAt(again)!).toISOString()).toBe(
      "2026-03-03T09:00:00.000Z",
    );
    // A task that failed and is running again has no terminal time at all.
    const back = taskNumbers("t-1", [
      ...base,
      committed("failed", "2026-03-01T11:00:00Z"),
      ev("task.retried", "2026-03-02T09:00:00Z"),
      committed("running", "2026-03-02T09:00:01Z"),
    ]);
    expect(terminalAt(back)).toBeUndefined();
    expect(numbersReport([back], {}).tasks).toBe(0);
  });

  it("the ranges: today from local midnight, 7 and 30 calendar days back, all from the epoch", () => {
    const now = Date.parse("2026-03-08T15:00:00Z");
    expect(iso(rangeOf("today", now, 0).from)).toBe("2026-03-08T00:00:00.000Z");
    expect(iso(rangeOf("7d", now, 0).from)).toBe("2026-03-02T00:00:00.000Z");
    expect(iso(rangeOf("30d", now, 0).from)).toBe("2026-02-07T00:00:00.000Z");
    expect(iso(rangeOf("90d", now, 0).from)).toBe("2025-12-09T00:00:00.000Z");
    expect(rangeOf("all", now, 0).from).toBe(0);
    for (const kind of ["today", "7d", "30d", "90d", "all"] as const)
      expect(rangeOf(kind, now, 0).to).toBe(now + 1);
    expect(iso(rangeOf("today", now, 120).from)).toBe(
      "2026-03-07T22:00:00.000Z",
    );
    expect(isRangeKind("7d")).toBe(true);
    expect(isRangeKind("90d")).toBe(true);
    expect(isRangeKind("week")).toBe(false);
    expect(isSplitKind("model")).toBe(true);
    expect(isSplitKind("stage")).toBe(false);
  });

  it("the period before a range: as many whole days, ending where the range starts; none before all time", () => {
    const now = Date.parse("2026-03-08T15:00:00Z");
    const before = (kind: "today" | "7d" | "30d" | "90d") => {
      const range = previousRangeOf(kind, now, 0);
      return range && [iso(range.from), iso(range.to)];
    };
    expect(before("today")).toEqual([
      "2026-03-07T00:00:00.000Z",
      "2026-03-08T00:00:00.000Z",
    ]);
    expect(before("7d")).toEqual([
      "2026-02-23T00:00:00.000Z",
      "2026-03-02T00:00:00.000Z",
    ]);
    expect(before("90d")).toEqual([
      "2025-09-10T00:00:00.000Z",
      "2025-12-09T00:00:00.000Z",
    ]);
    // It ends where the range starts, so no task is in both, and it follows the same midnight.
    expect(previousRangeOf("30d", now, 120)?.to).toBe(
      rangeOf("30d", now, 120).from,
    );
    expect(previousRangeOf("all", now, 0)).toBeUndefined();
  });

  it("an answer a script or a test operator gave is never counted as a person’s", () => {
    expect(
      isPersonAction({ by: "human", channel: "cli", interactive: true }),
    ).toBe(true);
    expect(
      isPersonAction({ by: "human", channel: "cli", interactive: false }),
    ).toBe(false);
    // Nothing recorded: not a person either.
    expect(isPersonAction({ by: "human", channel: "cli" })).toBe(false);
    expect(isPersonAction({})).toBe(false);
    for (const who of [
      { by: "human", channel: "script", interactive: true },
      { by: "human", channel: "CI", interactive: true },
      { by: "test-operator", channel: "cli", interactive: true },
      { by: "release bot", channel: "cli", interactive: true },
      // A channel names a script, CI or a bot by one of its words, not only by the whole of it.
      { by: "human", channel: "ci-runner", interactive: true },
      { by: "human", channel: "bot-api", interactive: true },
      { by: "human", channel: "github_ci", interactive: true },
      { by: "human", channel: "nightly test run", interactive: true },
    ]) {
      expect(isPersonAction(who), JSON.stringify(who)).toBe(false);
    }
    // A word that merely holds one of those letters is not one of them.
    for (const channel of ["cli", "latest", "citrus", "robot", "subscript"]) {
      expect(
        isPersonAction({ by: "human", channel, interactive: true }),
        channel,
      ).toBe(true);
    }
  });
});

describe("numbers of the report: unit", () => {
  it("the split follows the last stage turn; a judge turn and a task with no turn say nothing", () => {
    const turn = (kind: string, time: string, who: Partial<NumbersEvent>) =>
      ev("turn.completed", time, {
        payload: { kind, usage: { costUsd: 1 } },
        ...who,
      });
    const t = taskNumbers("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      turn("stage", "2026-03-01T10:01:00Z", {
        worker: "planner",
        model: "m-1",
        adapter: "claude-code",
      }),
      turn("stage", "2026-03-01T10:02:00Z", {
        worker: "reviewer",
        model: "m-2",
        adapter: "codex",
      }),
      turn("judge", "2026-03-01T10:03:00Z", {
        worker: "scorer:quality",
        model: "m-judge",
        adapter: "claude-code",
      }),
      committed("completed", "2026-03-01T10:04:00Z"),
    ]);
    expect([
      splitKeyOf(t, "worker"),
      splitKeyOf(t, "model"),
      splitKeyOf(t, "adapter"),
    ]).toEqual(["reviewer", "m-2", "codex"]);
    expect(splitKeyOf(t, "none")).toBe("");
    // The last stage turn answers for all three: a field it does not record is "not recorded",
    // never what an earlier turn said.
    const partial = taskNumbers("t-3", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      turn("stage", "2026-03-01T10:01:00Z", {
        worker: "planner",
        model: "m-1",
        adapter: "claude-code",
      }),
      turn("stage", "2026-03-01T10:02:00Z", { worker: "implementer" }),
      committed("completed", "2026-03-01T10:04:00Z"),
    ]);
    expect([
      splitKeyOf(partial, "worker"),
      splitKeyOf(partial, "model"),
      splitKeyOf(partial, "adapter"),
    ]).toEqual(["implementer", NOT_RECORDED, NOT_RECORDED]);
    // The judge turn still counts in the cost.
    expect(t.cost).toMatchObject({ usd: 3, reported: 3 });
    const bare = taskNumbers("t-2", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      committed("completed", "2026-03-01T10:04:00Z"),
    ]);
    expect(splitKeyOf(bare, "model")).toBe(NOT_RECORDED);
    expect(
      numbersReport([t, bare], { split: "model" }).groups.map((g) => [
        g.key,
        g.tasks,
      ]),
    ).toEqual([
      ["m-2", 1],
      [NOT_RECORDED, 1],
    ]);
  });

  it("an answer an earlier approval gave on the way is no intervention", () => {
    const person = { by: "human", channel: "cli", interactive: true };
    const approval = { gateId: "g-1", gate: "ship", stage: "plan", to: "x" };
    const given = { by: "approval", channel: "runtime", approval };
    const task = taskNumbers("t-1", [
      ...[person, given, given].map((payload) =>
        ev("gate.answered", "2026-03-01T11:30:00Z", { payload }),
      ),
      committed("completed", "2026-03-01T12:00:00Z"),
    ]);
    const iv = numbersReport([task], {}).total.interventions;
    expect(iv.gateAnswers.count.value).toBe(1);
    expect(iv.gateAnswersPerson.count.value).toBe(1);
    expect(iv.gateAnswersNonInteractive.count.value).toBe(0);
  });

  it("a completed task is clean when it had no hand: a gate answer and a kickback are none, a retry is", () => {
    const done = (extra: NumbersEvent[]): TaskNumbers =>
      taskNumbers("t-1", [
        ev("task.created", "2026-03-01T10:00:00Z"),
        ...extra,
        committed("completed", "2026-03-01T12:00:00Z"),
      ]);
    const gateOpened = (mode: string) =>
      ev("gate.opened", "2026-03-01T11:00:00Z", {
        payload: { gateId: "g-1", gate: "ship", mode },
      });
    const answered = ev("gate.answered", "2026-03-01T11:30:00Z", {
      payload: {
        gateId: "g-1",
        gate: "ship",
        by: "human",
        channel: "cli",
        interactive: true,
      },
    });
    expect(shareOf(done([gateOpened("completion"), answered]))).toBe(1);
    expect(shareOf(done([gateOpened("requested"), answered]))).toBe(1);
    expect(shareOf(done([gateOpened("limit"), answered]))).toBe(0);
    expect(
      shareOf(
        done([
          ev("edge.chosen", "2026-03-01T11:40:00Z", {
            payload: { kickback: true },
          }),
        ]),
      ),
    ).toBe(1);
    expect(
      shareOf(
        done([
          ev("task.retried", "2026-03-01T11:40:00Z", {
            payload: { by: "human", channel: "cli" },
          }),
        ]),
      ),
    ).toBe(0);
  });
});

describe("the share done autonomously is of every task that ended", () => {
  const END = "2026-03-01T12:00:00Z";
  const some = (name: string, count: number, events: NumbersEvent[]) =>
    Array.from({ length: count }, (_, at) =>
      taskNumbers(`t-${name}-${at}`, [
        ev("task.created", "2026-03-01T10:00:00Z"),
        ...events,
      ]),
    );
  const retried = ev("task.retried", "2026-03-01T11:00:00Z");
  const completed = [
    ...some("clean", 4, [committed("completed", END)]),
    ...some("helped", 2, [retried, committed("completed", END)]),
  ];

  it("counts a failed and a cancelled task against it", () => {
    const clean = cleanOf([
      ...completed,
      ...some("failed", 3, [committed("failed", END)]),
      ...some("cancelled", 1, [ev("task.cancelled", END)]),
    ]);
    expect(clean).toEqual({
      share: {
        value: 0.4,
        tasks: ["t-clean-0", "t-clean-1", "t-clean-2", "t-clean-3"],
      },
      of: 10,
    });
  });

  it("is the share of the completed tasks, as before, when no task failed or was cancelled", () => {
    const clean = cleanOf(completed);
    expect(clean.share.value).toBe(4 / 6);
    expect(clean.of).toBe(6);
  });

  it("is zero when every task failed, and null when none ended", () => {
    expect(cleanOf(some("failed", 2, [committed("failed", END)]))).toEqual({
      share: { value: 0, tasks: [] },
      of: 2,
    });
    expect(cleanOf(some("running", 1, [committed("running", END)]))).toEqual({
      share: { value: null, tasks: [] },
      of: 0,
    });
  });

  it("says so in its definition", () => {
    expect(NUMBER_DEFINITIONS.clean).toMatch(
      /^Of every task that ended in the range .*, the share .*: a failed or cancelled task counts against it\.$/,
    );
  });
});

describe("numbers of the report: unit", () => {
  it("counts the named numbers by stage, by check and by command, and never adds a missing cost as zero", () => {
    const t = taskNumbers("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      ev("visit.counted", "2026-03-01T10:01:00Z", {
        stage: "plan",
        payload: { visit: 1 },
      }),
      ev("visit.counted", "2026-03-01T10:02:00Z", {
        stage: "implement",
        payload: { visit: 3 },
      }),
      ev("turn.completed", "2026-03-01T10:03:00Z", {
        payload: { kind: "stage" },
      }),
      ev("check.ran", "2026-03-01T10:04:00Z", {
        payload: { name: "build", passed: false },
      }),
      ev("check.ran", "2026-03-01T10:05:00Z", {
        payload: { name: "build", passed: false },
      }),
      ev("check.ran", "2026-03-01T10:06:00Z", {
        payload: { name: "lint", passed: true },
      }),
      ev("output.rejected", "2026-03-01T10:07:00Z", {
        payload: { reason: "check build failed" },
      }),
      ev("permission.decided", "2026-03-01T10:08:00Z", {
        payload: {
          tool: "shell",
          command: "rm -rf /",
          decision: "denied",
          reason: "destructive",
        },
      }),
      ev("permission.decided", "2026-03-01T10:09:00Z", {
        payload: { tool: "shell", command: "npm test", decision: "allowed" },
      }),
      ev("permission.decided", "2026-03-01T10:10:00Z", {
        payload: { tool: "write", decision: "denied" },
      }),
      committed("completed", "2026-03-01T10:11:00Z"),
    ]);
    const report = numbersReport([t], {});
    expect(report.total.rework.stages).toEqual([
      { name: "implement", value: 2, tasks: ["t-1"] },
    ]);
    expect(report.total.rework.failedChecks).toEqual([
      { name: "build", value: 2, tasks: ["t-1"] },
    ]);
    expect(report.total.rework.rejectedOutputs).toEqual({
      value: 1,
      tasks: ["t-1"],
    });
    // Denials group by the class of the request, not by the whole command text, and a request
    // with no command by the tool and where it aimed.
    expect(report.denials).toEqual([
      {
        name: "rm",
        value: 1,
        tasks: ["t-1"],
        examples: ["rm -rf /"],
        reasons: [{ reason: "destructive", count: 1 }],
      },
      {
        name: "tool write, no path",
        value: 1,
        tasks: ["t-1"],
        examples: ["write"],
        reasons: [],
      },
    ]);
    // One turn, no usage: the sum is "not reported", and the turn is counted as such.
    expect(report.total.cost.sum.value).toBeNull();
    // Nothing reported a cost, so the sum still leads to the completed tasks it is about.
    expect(report.total.cost.sum.tasks).toEqual(["t-1"]);
    expect(report.total.cost.median.value).toBeNull();
    expect(report.total.cost.turnsNotReported).toEqual({
      value: 1,
      tasks: ["t-1"],
    });
    expect(report.total.cost.tasksNotReported).toEqual({
      value: 1,
      tasks: ["t-1"],
    });
  });

  it("a refused tool call is grouped by the workspace the reader names, not by the shape of the path", () => {
    const denied = (title: string) =>
      ev("permission.decided", "2026-03-01T10:08:00Z", {
        payload: { tool: title, toolKind: "read", decision: "denied" },
      });
    const log = [
      ev("task.created", "2026-03-01T10:00:00Z"),
      // The task's workspace, reached through a link: `/tmp` is `/private/tmp` on macOS.
      denied("Read /private/tmp/h/factories/f-1/workspaces/t-1/src/a.ts"),
      // The shape of a workspace path, but not this task's workspace: another home entirely.
      denied("Read /elsewhere/factories/f-9/workspaces/t-1/secret.txt"),
      committed("completed", "2026-03-01T10:11:00Z"),
    ];
    const roots = [
      "/tmp/h/factories/f-1/workspaces/t-1",
      "/private/tmp/h/factories/f-1/workspaces/t-1",
    ];
    const told = taskNumbers("t-1", log, { workspaceOf: () => roots });
    expect(told.denials["tool Read, inside the workspace"]?.count).toBe(1);
    expect(told.denials["tool Read, outside the workspace"]?.count).toBe(1);
    // Without the roots the fold can only read `…/workspaces/<task-id>/…` out of the path, and
    // then a path of that shape in another home passes as this task's own.
    const guessed = taskNumbers("t-1", log);
    expect(guessed.denials["tool Read, inside the workspace"]?.count).toBe(2);
    expect(guessed.denials["tool Read, outside the workspace"]).toBeUndefined();
    // A reader that names no root at all gets the fallback, not an empty answer.
    expect(taskNumbers("t-1", log, { workspaceOf: () => [] }).denials).toEqual(
      guessed.denials,
    );
  });

  it("a completed task with no agent turn at all reported no cost either", () => {
    const bare = taskNumbers("t-9", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      committed("completed", "2026-03-01T10:01:00Z"),
    ]);
    const cost = numbersReport([bare], {}).total.cost;
    expect(cost.sum.value).toBeNull();
    expect(cost.median.value).toBeNull();
    expect(cost.tasksNotReported).toEqual({ value: 1, tasks: ["t-9"] });
    // It has no turn, so no turn of its reported nothing.
    expect(cost.turnsNotReported).toEqual({ value: 0, tasks: [] });
  });

  it("counts the tasks that have finished, whatever the range", () => {
    const done = taskNumbers("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      committed("completed", "2026-03-01T10:01:00Z"),
    ]);
    const running = taskNumbers("t-2", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      committed("running", "2026-03-01T10:01:00Z"),
    ]);
    const stopped = taskNumbers("t-3", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      ev("task.cancelled", "2026-03-01T10:02:00Z"),
    ]);
    expect(finishedCount([done, running, stopped])).toBe(2);
    expect(finishedCount([])).toBe(0);
  });
});

describe("numbers of the report: exact values on the fixture home", () => {
  let fixture: Fixture;
  let home: ReadHome;
  let all: TaskNumbers[];
  let byFactory: Map<string, TaskNumbers[]>;

  beforeAll(async () => {
    fixture = await makeFixture();
    home = new ReadHome({ env: fixture.env, now: () => FIXTURE_NOW });
    all = [];
    byFactory = new Map();
    for (const entry of home.factories()) {
      const store = home.store(entry);
      const of = store
        .listTasks()
        .map((task) => taskNumbers(task.id, store.events(task.id)));
      byFactory.set(entry.name, of);
      all.push(...of);
    }
  }, FIXTURE_HOOK_MS);
  afterAll(() => {
    home?.close();
    fixture?.cleanup();
  });

  const t = (role: string) => fixture.manifest.tasks[role]!;
  const report = (
    kind: "today" | "7d" | "30d" | "all",
    split: "none" | "worker" | "model" | "adapter" = "none",
  ) => numbersReport(all, { range: rangeOf(kind, FIXTURE_NOW, 0), split });
  /** The ids of a measure, as roles of the manifest, so a test reads like the fixture. */
  const roles = (ids: readonly string[]): string[] => {
    const byId = new Map(
      Object.entries(fixture.manifest.tasks).map(([role, id]) => [id, role]),
    );
    return ids.map((id) => byId.get(id) ?? id).toSorted();
  };

  it("says how many tasks have finished, in each scope, whatever the range", () => {
    // Twelve tasks in the fixture; seven of them have finished, five of those in storefront.
    expect(all).toHaveLength(12);
    expect(finishedCount(all)).toBe(7);
    expect(finishedCount(byFactory.get("storefront") ?? [])).toBe(5);
    expect(finishedCount(byFactory.get("docs-site") ?? [])).toBe(2);
    // The third factory is registered but was never run: it has no task, so nothing has finished.
    expect(byFactory.get("release-train")).toEqual([]);
    expect(finishedCount(byFactory.get("release-train") ?? [])).toBe(0);
  });

  it("today has no finished task at all: nothing to count, and no zeros to show", () => {
    const today = report("today");
    expect(today.tasks).toBe(0);
    expect(today.total.completed.value).toBe(0);
    expect(today.total.cost.sum.value).toBeNull();
    expect(today.total.clean.share.value).toBeNull();
    expect(today.total.timeToCompletion.median.value).toBeNull();
    expect(today.denials).toEqual([]);
  });

  it("counts the tasks that finished in the last 7 days, by status", () => {
    const week = report("7d").total;
    expect(week.tasks).toBe(7);
    expect(roles(week.completed.tasks)).toEqual([
      "completed",
      "kickback",
      "proof",
      "proofSecond",
      "retried",
    ]);
    expect(week.completed.value).toBe(5);
    expect(roles(week.failed.tasks)).toEqual(["failed"]);
    expect(week.failed.value).toBe(1);
    expect(roles(week.cancelled.tasks)).toEqual(["cancelled"]);
    expect(week.cancelled.value).toBe(1);
    // Nothing finished before day -6, so 30 days and all time count the same seven.
    expect(report("30d").tasks).toBe(7);
    expect(report("all").tasks).toBe(7);
  });

  it("the cost of the completed tasks: the sum, the median, and what reported none", () => {
    const cost = report("7d").total.cost;
    // 0.1185 + 0.1934 + 0.1792 + 0.1201 + 0.1201
    expect(cost.sum.value).toBe(0.7313);
    expect(cost.median.value).toBe(0.1201);
    expect(roles(cost.median.tasks)).toEqual([
      "completed",
      "kickback",
      "proof",
      "proofSecond",
      "retried",
    ]);
    // Every completed task of the fixture reported some cost; nine of their turns reported none.
    expect(cost.tasksNotReported).toEqual({ value: 0, tasks: [] });
    expect(cost.turnsNotReported.value).toBe(9);
  });

  it("human interventions, each with its mean, and the script operator counted apart", () => {
    const iv = report("7d").total.interventions;
    expect(iv.gateAnswers.count.value).toBe(8);
    expect(iv.gateAnswers.mean).toBeCloseTo(8 / 7, 10);
    // One answer of the fixture is a person's at a terminal; the other seven are a script's.
    expect(iv.gateAnswersPerson.count.value).toBe(1);
    expect(roles(iv.gateAnswersPerson.count.tasks)).toEqual(["completed"]);
    expect(iv.gateAnswersNonInteractive.count.value).toBe(7);
    expect(roles(iv.gateAnswersNonInteractive.count.tasks)).toEqual([
      "kickback",
      "proof",
      "proofSecond",
      "retried",
    ]);
    expect(iv.kickbacks.count).toEqual({ value: 1, tasks: [t("kickback")] });
    expect(iv.retries.count).toEqual({ value: 1, tasks: [t("retried")] });
    expect(iv.cancels.count).toEqual({ value: 1, tasks: [t("cancelled")] });
    expect(iv.cancels.mean).toBeCloseTo(1 / 7, 10);
  });

  it("the share of the tasks that ended done autonomously, the one sent back at a gate included", () => {
    const clean = report("7d").total.clean;
    expect(clean.of).toBe(7);
    expect(clean.share.value).toBe(4 / 7);
    expect(roles(clean.share.tasks)).toEqual([
      "completed",
      "kickback",
      "proof",
      "proofSecond",
    ]);
  });

  it("time to completion: the median and the 90th percentile of the completed tasks", () => {
    const ttc = report("7d").total.timeToCompletion;
    // The fixture clock ticks one second for each event written (a `turn.started` included): the
    // middle task of the five takes 51 s, the retried one 4 h 30 m 30 s.
    expect(ttc.median.value).toBe(51_000);
    expect(ttc.p90.value).toBe(16_230_000);
    expect(roles(ttc.median.tasks)).toEqual([
      "completed",
      "kickback",
      "proof",
      "proofSecond",
      "retried",
    ]);
  });

  it("rework: stage visits above one, rejected outputs and failed checks by name", () => {
    const rework = report("7d").total.rework;
    expect(rework.stages).toEqual([
      { name: "implement", value: 1, tasks: [t("kickback")] },
      { name: "plan", value: 1, tasks: [t("kickback")] },
    ]);
    // One result that did not match the output schema, and two runs of three failed checks.
    expect(rework.rejectedOutputs.value).toBe(7);
    expect(roles(rework.rejectedOutputs.tasks)).toEqual([
      "completed",
      "failed",
      "retried",
    ]);
    expect(rework.failedChecks).toEqual([
      {
        name: "change-file",
        value: 6,
        tasks: [t("failed"), t("retried")].toSorted(),
      },
    ]);
  });

  it("permission denials by the class of the request, with the commands as examples", () => {
    // The group is the command's class — one line, no path of this machine — and the commands
    // themselves are the examples the row opens, markup and all.
    expect(report("7d").denials).toEqual([
      {
        name: "echo",
        value: 3,
        tasks: [t("failed")],
        examples: ['echo "<script>alert(1)</script>" > index.html'],
        reasons: [],
      },
      {
        name: "rm",
        value: 3,
        tasks: [t("failed")],
        examples: ["rm -rf build && npm run build"],
        reasons: [],
      },
    ]);
  });

  it("splits by worker, by model and by adapter; the groups add up to the whole", () => {
    const worker = report("all", "worker");
    expect(worker.groups.map((g) => [g.key, g.tasks])).toEqual([
      ["foreman", 3],
      ["implementer", 2],
      ["reviewer", 2],
    ]);
    const model = report("all", "model");
    expect(
      model.groups.map((g) => [
        g.key,
        g.tasks,
        g.completed.value,
        g.cost.sum.value,
      ]),
    ).toEqual([
      ["fixture-model", 5, 3, 0.4911],
      ["fixture-reviewer", 2, 2, 0.2402],
    ]);
    const adapter = report("all", "adapter");
    expect(adapter.groups.map((g) => [g.key, g.tasks])).toEqual([
      ["claude-code", 5],
      ["codex", 2],
    ]);
    for (const r of [worker, model, adapter])
      expect(sums(r.groups)).toBe(r.tasks);
    // The codex group is the two docs-site tasks a reviewer finished: both clean, no kickback.
    const codex = adapter.groups.find((g) => g.key === "codex")!;
    expect(codex.clean.share.value).toBe(1);
    expect(codex.interventions.kickbacks.count.value).toBe(0);
    expect(report("all").groups).toEqual([]);
  });
});

describe("docs/ui.md", () => {
  const doc = readFileSync(
    new URL("../../docs/ui.md", import.meta.url),
    "utf8",
  );

  it("holds every number’s definition exactly as the code computes it", () => {
    for (const [key, definition] of Object.entries(NUMBER_DEFINITIONS)) {
      expect(doc, key).toContain(definition);
    }
  });
});
