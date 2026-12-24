/**
 * The numbers are pure functions over events. Unit cases first, then exact values on the fixture
 * home (its fake agent reports fixed costs; edge turns and the report turn report none).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  addTurnCost,
  costOf,
  countByStatus,
  emptyCost,
  mergeCost,
  reworkCount,
  standardRanges,
  startOfDay,
  taskFacts,
  timeInCurrentState,
  turnCosts,
  type NumbersEvent,
} from "../../src/numbers/index.js";
import { ReadHome } from "../../src/runtime/read.js";
import { FIXTURE_NOW } from "../../src/ui/fixture/make-fixture-home.js";
import { FIXTURE_HOOK_MS, makeFixture, type Fixture } from "../ui/helpers.js";

const ev = (
  type: string,
  time: string,
  extra: Partial<NumbersEvent> = {},
): NumbersEvent => ({ type, time, taskId: "t-1", ...extra });

/** What a sum carries when no turn's cost was estimated (the fixture's agent reports costs). */
const NONE_ESTIMATED = { estimatedUsd: null, estimated: 0 } as const;

describe("numbers: unit", () => {
  it("status and time in the current state follow the status-changing events only", () => {
    const events = [
      ev("task.created", "2026-03-01T10:00:00Z"),
      ev("step.committed", "2026-03-01T10:00:05Z", {
        payload: { status: "running" },
      }),
      ev("step.committed", "2026-03-01T10:00:09Z", {
        payload: { status: "running" },
      }),
      ev("step.committed", "2026-03-01T10:01:00Z", {
        payload: { status: "failed" },
      }),
      ev("task.retried", "2026-03-01T11:00:00Z"),
      ev("step.committed", "2026-03-01T11:00:02Z", {
        payload: { status: "running" },
      }),
      ev("unknown.type", "2026-03-01T11:00:03Z", {
        payload: { status: "completed" },
      }),
    ];
    const facts = taskFacts("t-1", events);
    expect(facts.status).toBe("running");
    expect(facts.statusSince).toBe("2026-03-01T11:00:02Z");
    expect(facts.createdAt).toBe("2026-03-01T10:00:00Z");
    expect(timeInCurrentState(facts, Date.parse("2026-03-01T11:00:12Z"))).toBe(
      10_000,
    );
    expect(timeInCurrentState({}, 0)).toBeUndefined();
    expect(
      taskFacts("t-1", [
        ...events,
        ev("task.cancelled", "2026-03-01T12:00:00Z"),
      ]).status,
    ).toBe("cancelled");
  });

  it("rework is how often the task was sent back; the visits per stage are the highest counted", () => {
    const facts = taskFacts("t-1", [
      ev("visit.counted", "x", { stage: "plan", payload: { visit: 1 } }),
      ev("visit.counted", "x", { stage: "implement", payload: { visit: 1 } }),
      ev("visit.counted", "x", { stage: "plan", payload: { visit: 2 } }),
      ev("visit.counted", "x", { stage: "implement", payload: { visit: 3 } }),
      ev("visit.counted", "x", { stage: "report", payload: { visit: 1 } }),
    ]);
    expect(facts.visits).toEqual({ plan: 2, implement: 3, report: 1 });
    expect(reworkCount(facts)).toBe(1);
    expect(reworkCount(taskFacts("t-1", []))).toBe(0);
  });

  it("a missing cost is counted as not reported, never as zero", () => {
    const sum = emptyCost();
    addTurnCost(sum, { costUsd: 0.1, inputTokens: 10, outputTokens: 2 });
    addTurnCost(sum, { inputTokens: 5 });
    addTurnCost(sum, undefined);
    addTurnCost(sum, { costUsd: 0.2 });
    expect(sum).toEqual({
      usd: 0.3,
      reported: 2,
      ...NONE_ESTIMATED,
      notReported: 2,
      inputTokens: 15,
      outputTokens: 2,
    });
    const none = emptyCost();
    addTurnCost(none, null);
    expect(none).toEqual({
      usd: null,
      reported: 0,
      ...NONE_ESTIMATED,
      notReported: 1,
      inputTokens: null,
      outputTokens: null,
    });
    expect(mergeCost(emptyCost(), none).usd).toBeNull();
    expect(mergeCost(sum, none)).toEqual({
      usd: 0.3,
      reported: 2,
      ...NONE_ESTIMATED,
      notReported: 3,
      inputTokens: 15,
      outputTokens: 2,
    });
  });

  it("today starts at local midnight; 7 days is today and the 6 days before; ranges are half-open", () => {
    const now = Date.parse("2026-03-08T15:00:00Z");
    expect(new Date(startOfDay(now, 0)).toISOString()).toBe(
      "2026-03-08T00:00:00.000Z",
    );
    expect(new Date(startOfDay(now, 120)).toISOString()).toBe(
      "2026-03-07T22:00:00.000Z",
    );
    expect(new Date(startOfDay(now, -600)).toISOString()).toBe(
      "2026-03-08T10:00:00.000Z",
    );
    const { today, week } = standardRanges(now, 0);
    expect(new Date(week.from).toISOString()).toBe("2026-03-02T00:00:00.000Z");
    const turns = turnCosts([
      ev("turn.completed", "2026-03-01T23:59:59Z", {
        payload: { usage: { costUsd: 1 } },
      }),
      ev("turn.completed", "2026-03-02T00:00:00Z", {
        payload: { usage: { costUsd: 2 } },
      }),
      ev("turn.completed", "2026-03-08T00:00:00Z", {
        payload: { usage: { costUsd: 4 } },
      }),
      ev("turn.completed", "2026-03-08T15:00:00Z", { payload: {} }),
      ev("stage.started", "2026-03-08T15:00:00Z"),
    ]);
    expect(costOf(turns, today)).toEqual({
      usd: 4,
      reported: 1,
      ...NONE_ESTIMATED,
      notReported: 1,
      inputTokens: null,
      outputTokens: null,
    });
    expect(costOf(turns, week).usd).toBe(6);
    expect(costOf(turns).usd).toBe(7);
  });
});

describe("numbers: unit", () => {
  it("the turn in flight is the latest turn.started, unless its session key was answered after it", () => {
    const started = (
      time: string,
      sessionKey: string,
      extra: Partial<NumbersEvent> = {},
    ) =>
      ev("turn.started", time, {
        stage: "implement",
        worker: "implementer",
        adapter: "claude-code",
        model: "m-1",
        ...extra,
        payload: { kind: "stage", sessionKey, attempt: 1, visit: 2 },
      });
    const completed = (time: string, sessionKey: string) =>
      ev("turn.completed", time, {
        payload: { sessionKey, usage: { costUsd: 0.5 } },
      });

    const running = taskFacts("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      started("2026-03-01T10:00:05Z", "t-1:implementer"),
    ]);
    expect(running.openTurn).toEqual({
      kind: "stage",
      sessionKey: "t-1:implementer",
      attempt: 1,
      visit: 2,
      startedAt: "2026-03-01T10:00:05Z",
      stage: "implement",
      worker: "implementer",
      adapter: "claude-code",
      model: "m-1",
    });
    // The answer clears it; the cost is the one number it touches, and only through turn.completed.
    const answered = taskFacts("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      started("2026-03-01T10:00:05Z", "t-1:implementer"),
      completed("2026-03-01T10:20:00Z", "t-1:implementer"),
    ]);
    expect(answered.openTurn).toBeUndefined();
    expect(answered.cost.reported).toBe(1);
    // A turn that died (no answer) and the turn asked again: the latest announcement is the one.
    const resumed = taskFacts("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      started("2026-03-01T10:00:05Z", "t-1:implementer"),
      started("2026-03-01T11:00:00Z", "t-1:implementer"),
    ]);
    expect(resumed.openTurn?.startedAt).toBe("2026-03-01T11:00:00Z");
    expect(resumed.cost.reported + resumed.cost.notReported).toBe(0);
    // A judge turn of another conversation does not clear a stage turn in flight.
    const other = taskFacts("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      started("2026-03-01T10:00:05Z", "t-1:implementer"),
      completed("2026-03-01T10:10:00Z", "t-1:score:x"),
    ]);
    expect(other.openTurn?.sessionKey).toBe("t-1:implementer");
    // A judge turn of a gate's policy that failed has a vote and no turn.completed.
    const voted = taskFacts("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      started("2026-03-01T10:00:05Z", "t-1:autonomy:p:1"),
      ev("autonomy.voted", "2026-03-01T10:01:00Z", {
        payload: { sessionKey: "t-1:autonomy:p:1" },
      }),
    ]);
    expect(voted.openTurn).toBeUndefined();
    // A turn that died, then a turn of another conversation that answered (a retry on another
    // worker): nothing is in flight. The dead one must not come back as "running" for ever — a
    // task's turns are asked one at a time, so an older announcement is never one still running.
    const elsewhere = taskFacts("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      started("2026-03-01T10:00:05Z", "t-1:implementer"),
      started("2026-03-01T11:00:00Z", "t-1:reviewer", { worker: "reviewer" }),
      completed("2026-03-01T11:05:00Z", "t-1:reviewer"),
    ]);
    expect(elsewhere.openTurn).toBeUndefined();
    // ... and the turn asked after that one is in flight again.
    const again = taskFacts("t-1", [
      ev("task.created", "2026-03-01T10:00:00Z"),
      started("2026-03-01T10:00:05Z", "t-1:implementer"),
      started("2026-03-01T11:00:00Z", "t-1:reviewer", { worker: "reviewer" }),
      completed("2026-03-01T11:05:00Z", "t-1:reviewer"),
      started("2026-03-01T11:06:00Z", "t-1:implementer"),
    ]);
    expect(again.openTurn?.sessionKey).toBe("t-1:implementer");
    expect(again.openTurn?.startedAt).toBe("2026-03-01T11:06:00Z");
  });

  it("counts by status name every status, zero included, and ignores unknown ones", () => {
    expect(countByStatus(["queued", "failed", "failed", "nonsense"])).toEqual({
      queued: 1,
      running: 0,
      waiting_gate: 0,
      waiting_retry: 0,
      completed: 0,
      failed: 2,
      cancelled: 0,
    });
  });
});

describe("an estimated cost in a sum", () => {
  it("is summed apart from a reported one and is not counted as a gap", () => {
    const sum = emptyCost();
    addTurnCost(sum, { costUsd: 0.1, inputTokens: 10, outputTokens: 2 });
    addTurnCost(sum, {
      estimatedCostUsd: 0.002,
      inputTokens: 1000,
      outputTokens: 20,
    });
    addTurnCost(sum, { inputTokens: 5 });
    // A reported cost wins over an estimate beside it; the runtime writes neither over the other.
    addTurnCost(sum, { costUsd: 0.2, estimatedCostUsd: 9 });
    expect(sum).toEqual({
      usd: 0.3,
      reported: 2,
      estimatedUsd: 0.002,
      estimated: 1,
      // Only the turn with neither a cost nor a price: "reported no cost" counts those alone.
      notReported: 1,
      inputTokens: 1015,
      outputTokens: 22,
    });
    const merged = mergeCost(emptyCost(), sum);
    expect(merged.estimatedUsd).toBe(0.002);
    expect(merged.estimated).toBe(1);
    expect(merged.notReported).toBe(1);
  });
});

describe("numbers: exact values on the fixture home", () => {
  let fixture: Fixture;
  let home: ReadHome;
  beforeAll(async () => {
    fixture = await makeFixture();
    home = new ReadHome({ env: fixture.env, now: () => FIXTURE_NOW });
  }, FIXTURE_HOOK_MS);
  afterAll(() => {
    home?.close();
    fixture?.cleanup();
  });

  const eventsOf = (factoryName: string, taskId?: string) => {
    const entry = home.factories().find((f) => f.name === factoryName);
    if (!entry) throw new Error(factoryName);
    const store = home.store(entry);
    return taskId === undefined
      ? store.listTasks().flatMap((t) => store.events(t.id))
      : store.events(taskId);
  };
  const facts = (factory: string, role: string) => {
    const id = fixture.manifest.tasks[role]!;
    return taskFacts(id, eventsOf(factory, id));
  };

  it("task counts by status", () => {
    const statuses = (name: string) =>
      home
        .store(home.factories().find((f) => f.name === name)!)
        .listTasks()
        .map((t) => taskFacts(t.id, eventsOf(name, t.id)).status!);
    expect(countByStatus(statuses("storefront"))).toEqual({
      queued: 1,
      running: 1,
      waiting_gate: 1,
      waiting_retry: 0,
      completed: 3,
      failed: 1,
      cancelled: 1,
    });
    expect(countByStatus(statuses("docs-site"))).toEqual({
      queued: 0,
      running: 0,
      waiting_gate: 2,
      waiting_retry: 0,
      completed: 2,
      failed: 0,
      cancelled: 0,
    });
  });

  it("cost per task, with the turns that reported none", () => {
    // plan 0.0124 + the rejected implement result 0.0218 + implement 0.0843; the edge turn and
    // the report turn report no cost.
    expect(facts("storefront", "completed").cost).toEqual({
      usd: 0.1185,
      reported: 3,
      ...NONE_ESTIMATED,
      notReported: 2,
      inputTokens: 11700,
      outputTokens: 1250,
    });
    // Two visits of plan and implement, two edge turns, one report.
    expect(facts("storefront", "kickback").cost).toEqual({
      usd: 0.1934,
      reported: 4,
      ...NONE_ESTIMATED,
      notReported: 3,
      inputTokens: 18200,
      outputTokens: 2120,
    });
    // Three failed attempts at 0.0391 after a 0.0124 plan.
    expect(facts("storefront", "failed").cost).toEqual({
      usd: 0.1297,
      reported: 4,
      ...NONE_ESTIMATED,
      notReported: 0,
      inputTokens: 14100,
      outputTokens: 1040,
    });
    // plan 0.0311 + implement 0.0587 + review 0.0219 + two judge turns at 0.0042; the review edge reports none.
    expect(facts("docs-site", "proof").cost).toEqual({
      usd: 0.1201,
      reported: 5,
      ...NONE_ESTIMATED,
      notReported: 1,
      inputTokens: 12500,
      outputTokens: 1230,
    });
    expect(facts("storefront", "queued").cost).toEqual(emptyCost());
  });

  it("cost per factory today and over 7 days", () => {
    const { today, week } = standardRanges(FIXTURE_NOW, 0);
    const shop = turnCosts(eventsOf("storefront"));
    const docs = turnCosts(eventsOf("docs-site"));
    expect(costOf(shop, today)).toEqual({
      usd: 0.096,
      reported: 3,
      ...NONE_ESTIMATED,
      notReported: 0,
      inputTokens: 10000,
      outputTokens: 1110,
    });
    expect(costOf(shop, week)).toEqual({
      usd: 0.8135,
      reported: 21,
      ...NONE_ESTIMATED,
      notReported: 7,
      inputTokens: 81200,
      outputTokens: 8270,
    });
    expect(costOf(docs, today)).toEqual({
      usd: 0.1293,
      reported: 5,
      ...NONE_ESTIMATED,
      notReported: 0,
      inputTokens: 11800,
      outputTokens: 1490,
    });
    expect(costOf(docs, week)).toEqual({
      usd: 0.3611,
      reported: 13,
      ...NONE_ESTIMATED,
      notReported: 2,
      inputTokens: 35000,
      outputTokens: 3830,
    });
  });

  it("rework per task and time in the current state", () => {
    // Plan, implement, and from a gate back to plan and on to implement: once, though two stages
    // were entered again.
    expect(reworkCount(facts("storefront", "kickback"))).toBe(1);
    expect(facts("storefront", "kickback").visits).toMatchObject({
      plan: 2,
      implement: 2,
    });
    expect(reworkCount(facts("storefront", "completed"))).toBe(0);
    // The queued task was created at 12:00:01 on the fixture's day; "now" is 15:00:00.
    expect(timeInCurrentState(facts("storefront", "queued"), FIXTURE_NOW)).toBe(
      3 * 3_600_000 - 1000,
    );
    expect(facts("storefront", "retried").status).toBe("completed");
    expect(facts("storefront", "cancelled").status).toBe("cancelled");
  });
});
