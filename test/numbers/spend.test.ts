/**
 * The fold of a task's spend and the report over it: what counts as a merge, which rule places a
 * number in a range, and that a missing cost is never a zero. The sums over a whole home are in
 * `test/ui/spend.test.ts`.
 */
import { describe, expect, it } from "vitest";
import {
  emptyTaskSpend,
  foldTaskSpend,
  SPEND_DEFINITIONS,
  SPEND_EVENT_TYPES,
  spendReport,
  startOfWeek,
  type NumbersEvent,
  type SpendTask,
} from "../../src/numbers/index.js";

const at = (day: number, hour = 12) => Date.UTC(2026, 2, day, hour);
const iso = (ms: number) => new Date(ms).toISOString();

const event = (
  type: string,
  time: number,
  payload: unknown,
  rest: Partial<NumbersEvent> = {},
): NumbersEvent => ({ type, time: iso(time), payload, ...rest });

const turn = (
  time: number,
  usage: unknown,
  rest: Partial<NumbersEvent> & { kind?: string; durationMs?: unknown } = {},
) => {
  const { kind = "stage", durationMs, ...envelope } = rest;
  return event(
    "turn.completed",
    time,
    { kind, usage, visit: 1, ...(durationMs !== undefined && { durationMs }) },
    { worker: "implementer", model: "model-a", ...envelope },
  );
};

function task(
  id: string,
  events: NumbersEvent[],
  ended?: SpendTask["ended"],
  visits: Record<string, number> = {},
): SpendTask {
  const spend = emptyTaskSpend(id);
  for (const one of events) foldTaskSpend(spend, one);
  return { spend, visits, ...(ended !== undefined && { ended }) };
}

const NOW = at(8, 15);
const WEEK = { from: at(2, 0), to: NOW };
const ALL = { from: 0, to: NOW };
const options = (range = WEEK) => ({ range, now: NOW, offsetMinutes: 0 });

describe("foldTaskSpend", () => {
  it("reads the request's first line, the name, the ticket and the automation", () => {
    const { spend } = task("t", [
      event("task.created", at(3), {
        request: `  ${"a".repeat(250)}\nsecond line`,
        name: "gift",
        ticket: "X-gift",
        trigger: { automation: "nightly", key: "k" },
      }),
    ]);
    expect(spend.title).toHaveLength(200);
    expect(spend.title?.endsWith("…")).toBe(true);
    expect(spend).toMatchObject({
      name: "gift",
      ticket: "X-gift",
      automation: "nightly",
    });
  });

  it("has the newest name of a renamed task, and none once it was taken away", () => {
    const created = event("task.created", at(3), { request: "r", name: "old" });
    const renamed = event("task.renamed", at(4), { name: "new" });
    const taken = event("task.renamed", at(5), {});
    expect(task("t", [created, renamed]).spend.name).toBe("new");
    expect(task("t", [created, renamed, taken]).spend).not.toHaveProperty(
      "name",
    );
  });

  it("counts a merge only where an accepted output says so", () => {
    const merged = task("t", [
      event("output.accepted", at(3), { outputs: { result: "queued" } }),
      event("output.accepted", at(3, 13), {
        outputs: { result: "merged", commit: "abc" },
      }),
    ]);
    expect(merged.spend.merged).toEqual({ at: iso(at(3, 13)), commit: "abc" });
    const not = task("t", [
      event("output.accepted", at(3), { outputs: { result: "queued" } }),
      event("output.accepted", at(3), { outputs: "merged" }),
      event("deliver.synced", at(3), { outcome: "merged" }),
      event("output.accepted", at(3), null),
    ]);
    expect(not.spend.merged).toBeUndefined();
    const bare = task("t", [
      event("output.accepted", at(3), { outputs: { result: "merged" } }),
    ]);
    expect(bare.spend.merged).toEqual({ at: iso(at(3)) });
  });

  it("keeps a pull request's address only when it is https, and the last one wins", () => {
    const { spend } = task("t", [
      event("deliver.pull_request", at(3), { number: 4, url: "https://x/4" }),
      event("deliver.pull_request", at(3), { url: "https://x/5" }),
      event("deliver.pull_request", at(4), {
        number: 6,
        url: "javascript:alert(1)",
      }),
    ]);
    expect(spend.pullRequest).toEqual({ number: 6 });
  });

  it("drops a turn with no time, and a time taken that is no length", () => {
    const { spend } = task("t", [
      { ...turn(at(3), { costUsd: 1 }), time: "never" },
      turn(at(3), { costUsd: 1 }, { durationMs: -5 }),
      turn(at(3), { costUsd: 1 }, { durationMs: "long" }),
      turn(at(3), { costUsd: 1 }, { durationMs: 40 }),
    ]);
    expect(spend.turns.map(({ durationMs }) => durationMs)).toEqual([
      undefined,
      undefined,
      40,
    ]);
  });

  it("reads only the events it names, and each number has a definition", () => {
    expect(SPEND_EVENT_TYPES).toEqual([
      "task.created",
      "task.renamed",
      "session.configured",
      "session.started",
      "session.resumed",
      "turn.completed",
      "turn.corrected",
      "output.accepted",
      "deliver.pull_request",
      "visit.counted",
      "stage.ended",
    ]);
    const { spend } = task("t", [event("gate.opened", at(3), {})]);
    expect(spend).toEqual(emptyTaskSpend("t"));
    for (const text of Object.values(SPEND_DEFINITIONS))
      expect(text.length).toBeGreaterThan(20);
  });
});

describe("spendReport", () => {
  it("places spend by the turn's time and a task's cost by the task's end", () => {
    // A turn last week and one this week; the task ended this week.
    const one = task(
      "t",
      [turn(at(1), { costUsd: 4 }), turn(at(3), { costUsd: 1 })],
      { status: "completed", at: at(3, 13) },
    );
    const report = spendReport([one], options());
    expect(report.spend.usd).toBe(1);
    // The task's cost is all it ever cost, whenever its turns ran.
    expect(report.completed.cost.usd).toBe(5);
    expect(report.completed.each).toBe(5);
  });

  it("says nothing of a cost where no turn reported one: never zero", () => {
    const one = task(
      "t",
      [
        turn(at(3), { inputTokens: 10 }),
        event("output.accepted", at(3), { outputs: { result: "merged" } }),
      ],
      { status: "completed", at: at(3, 13) },
    );
    const report = spendReport([one], options());
    expect(report.spend).toMatchObject({ usd: null, notReported: 1 });
    expect(report.dailyUsd).toBeNull();
    expect(report.merged.tasks).toEqual(["t"]);
    expect(report.merged.each).toBeNull();
    expect(report.merged.perThousand).toBeNull();
    expect(report.merged.agentMs).toBeNull();
    expect(report.scorers.cost.usd).toBeNull();
    // It has no amount at all, so it is not among the most expensive.
    expect(report.expensive).toEqual([]);
    expect(report.byWorker[0]?.each).toBeNull();
  });

  it("does not count a merge of a task that did not complete, or one still running", () => {
    const merge = event("output.accepted", at(3), {
      outputs: { result: "merged" },
    });
    const failed = task("f", [turn(at(3), { costUsd: 1 }), merge], {
      status: "failed",
      at: at(3, 13),
    });
    const running = task("r", [turn(at(3), { costUsd: 1 }), merge]);
    const report = spendReport([failed, running], options());
    expect(report.merged.tasks).toEqual([]);
    expect(report.spend.usd).toBe(2);
    expect(report.completed.tasks).toEqual([]);
  });

  it("keeps a free merge from dividing by zero", () => {
    const free = task(
      "t",
      [
        turn(at(3), { costUsd: 0 }),
        event("output.accepted", at(3), { outputs: { result: "merged" } }),
      ],
      { status: "completed", at: at(3, 13) },
    );
    const { merged } = spendReport([free], options());
    expect(merged.each).toBe(0);
    expect(merged.perThousand).toBeNull();
  });

  it("names a week by its Monday where the reader is, and marks the one still running", () => {
    // Sunday 8 March 2026, 15:00 UTC: the week began on Monday the 2nd.
    expect(iso(startOfWeek(NOW, 0))).toBe("2026-03-02T00:00:00.000Z");
    // Ten hours east it is already Monday the 9th.
    expect(iso(startOfWeek(NOW, 600))).toBe("2026-03-08T14:00:00.000Z");
    // Ten hours west, Monday began at 10:00 UTC.
    expect(iso(startOfWeek(at(2, 5), -600))).toBe("2026-02-23T10:00:00.000Z");
    const one = task("t", [turn(at(3), { costUsd: 1 })]);
    const weeks = spendReport(
      [one],
      options({ from: at(1, 0) - 86_400_000 * 6, to: NOW }),
    ).weeks;
    expect(
      weeks.map(({ from, spend, current }) => [iso(from), spend.usd, current]),
    ).toEqual([
      ["2026-02-23T00:00:00.000Z", null, false],
      ["2026-03-02T00:00:00.000Z", 1, true],
    ]);
    expect(spendReport([], options(ALL)).weeks).toEqual([]);
    expect(spendReport([], options(ALL)).days).toBe(0);
  });

  it("compares with the period before only when one is given", () => {
    const one = task("t", [turn(at(1), { costUsd: 4 })]);
    expect(spendReport([one], options()).previous).toBeUndefined();
    const before = { from: at(2, 0) - 7 * 86_400_000, to: at(2, 0) };
    const report = spendReport([one], { ...options(), previous: before });
    expect(report.previous?.spend.usd).toBe(4);
    expect(report.previous?.days).toBe(7);
  });
});

describe("spendReport: turns recorded with their session's whole total", () => {
  const KEY = "t:implementer";
  const entered = (time: number, action: "new" | "load") =>
    event("session.configured", time, {
      sessionKey: KEY,
      sessionId: "s-1",
      action,
    });
  const ran = (time: number, usage: Record<string, number>) =>
    event(
      "turn.completed",
      time,
      { kind: "stage", visit: 1, sessionKey: KEY, usage },
      { id: `e-${time}`, worker: "implementer", model: "model-a" },
    );

  it("counts each with its own share, and says how many and how much less", () => {
    const one = task(
      "t",
      [
        entered(at(2), "new"),
        // The first turn of a session: its total is its share.
        ran(at(2, 13), { costUsd: 2 }),
        entered(at(3), "load"),
        // The session's total, 5, of which 2 was the first turn's.
        ran(at(3, 13), { costUsd: 5 }),
        // The session was kept: a share already.
        ran(at(4), { costUsd: 1 }),
        entered(at(5), "load"),
        // 6 so far, so this turn's own share is 1.5.
        ran(at(5, 13), { costUsd: 7.5 }),
        entered(at(6), "load"),
        // Recorded since the total is kept beside the share.
        ran(at(6, 13), { costUsd: 0.5, sessionCostUsd: 8 }),
      ],
      { status: "completed", at: at(7) },
    );
    const report = spendReport([one], options());
    // 2 + 3 + 1 + 1.5 + 0.5: what the session had cost in the end.
    expect(report.spend.usd).toBe(8);
    expect(report.byModel.map(({ cost }) => cost.usd)).toEqual([8]);
    expect(report.completed.cost.usd).toBe(8);
    // Recorded 5 for 3 and 7.5 for 1.5.
    expect(report.ownShares).toEqual({ turns: 2, lessUsd: 8 });
  });

  it("takes a total whole where the agent started its count again", () => {
    const one = task("t", [
      entered(at(2), "new"),
      ran(at(2, 13), { costUsd: 4 }),
      entered(at(3), "load"),
      ran(at(3, 13), { costUsd: 1 }),
    ]);
    const report = spendReport([one], options());
    expect(report.spend.usd).toBe(5);
    expect(report).not.toHaveProperty("ownShares");
  });
});

describe("spendReport: a corrected model", () => {
  const one = (...corrections: string[]) =>
    task("t", [
      turn(at(3), { costUsd: 2 }, { id: "e-1", model: "opus" }),
      turn(at(4), { costUsd: 1 }, { id: "e-2", model: "opus" }),
      ...corrections.map((model) =>
        event("turn.corrected", at(5), { turn: "e-1", model }),
      ),
    ]);
  const models = (of: SpendTask) =>
    spendReport([of], options()).byModel.map(({ model, cost }) => [
      model,
      cost.usd,
    ]);

  it("moves that turn's cost alone, and the last correction stands", () => {
    expect(models(one())).toEqual([["opus", 3]]);
    expect(models(one("claude-opus-4"))).toEqual([
      ["claude-opus-4", 2],
      ["opus", 1],
    ]);
    expect(models(one("claude-opus-4", "claude-opus-5"))).toEqual([
      ["claude-opus-5", 2],
      ["opus", 1],
    ]);
  });
});

describe("spendReport: rework and the most expensive tasks", () => {
  it("counts how often the tasks that ended were sent back, with the cost of the later visits", () => {
    const entered = (stage: string, visit: number) =>
      event("visit.counted", at(3), { visit, maxVisits: 5 }, { stage });
    const again = task(
      "t",
      [
        entered("build", 1),
        entered("review", 1),
        entered("build", 2),
        entered("review", 2),
        entered("build", 3),
        entered("review", 3),
        turn(at(3), { costUsd: 1 }),
        event("turn.completed", at(3, 13), {
          kind: "stage",
          visit: 2,
          usage: { costUsd: 0.5 },
        }),
        event("turn.completed", at(3, 14), {
          kind: "judge",
          visit: 2,
          usage: { costUsd: 9 },
        }),
      ],
      { status: "completed", at: at(3, 15) },
      { build: 3, review: 3 },
    );
    const once = task("o", [entered("build", 1), entered("review", 1)], {
      status: "completed",
      at: at(3, 15),
    });
    const { rework } = spendReport([again, once], options());
    expect(rework.rounds).toBe(2);
    expect(rework.tasks).toEqual(["t"]);
    expect(rework.cost.usd).toBe(0.5);
  });

  it("lists at most five of the most expensive, the estimated after the reported", () => {
    const made = (id: string, usage: unknown) =>
      task(id, [turn(at(3), usage)], { status: "completed", at: at(3, 13) });
    const tasks = [
      made("a", { costUsd: 1 }),
      made("b", { costUsd: 6 }),
      made("c", { estimatedCostUsd: 50 }),
      made("d", { costUsd: 3 }),
      made("e", { costUsd: 2 }),
      made("f", { costUsd: 5 }),
      made("g", { costUsd: 4 }),
    ];
    expect(
      spendReport(tasks, options()).expensive.map(({ taskId }) => taskId),
    ).toEqual(["b", "f", "g", "d", "e"]);
    expect(
      spendReport(tasks.slice(0, 3), options()).expensive.map(
        ({ taskId }) => taskId,
      ),
    ).toEqual(["b", "a", "c"]);
  });
});
