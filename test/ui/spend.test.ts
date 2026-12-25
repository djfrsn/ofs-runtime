/**
 * `GET /api/spend` over a home with real-shaped records, written through the runtime's own store
 * (`spend-home.ts`, where each task has what its turns reported beside it):
 * several models, turns with a reported cost, with an estimated one and with none, a merged and
 * an unmerged task, a failed and a running one, a scorer's turn and a task an automation started.
 *
 * Every figure of the answer is checked against a sum written out here by hand. Nothing of
 * `src/numbers` is read: the test would otherwise check the sums against themselves.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renameTask } from "../../src/runtime/rename.js";
import { openRuntime } from "../../src/runtime/runtime.js";
import type {
  NumbersResponse,
  TasksResponse,
} from "../../src/ui/server/api-types.js";
import type { SpendResponse } from "../../src/ui/server/api/spend-types.js";
import {
  FIXTURE_HOOK_MS,
  http,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";
import { HAIKU, LUNA, OPUS, SONNET, writeSpendHome } from "./spend-home.js";

let fixture: Fixture;
let ui: Running;
let port: number;
let factory: string;
/** The tasks of `spend-home.ts`, by the letter the sums call them. */
let ids: Record<"a" | "b" | "c" | "d" | "e", string>;

beforeAll(async () => {
  fixture = await makeFixture();
  ({ factory, ids } = await writeSpendHome(fixture));
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const spend = (query = "") =>
  json<SpendResponse>(port, `/api/spend?factory=${factory}${query}`);

/** A sum as the answer holds it, from the figures written beside each case. */
const sum = (
  usd: number | null,
  reported: number,
  tokens: [input: number, output: number] | null,
  rest: {
    estimatedUsd?: number;
    estimated?: number;
    notReported?: number;
  } = {},
) => ({
  usd,
  reported,
  estimatedUsd: rest.estimatedUsd ?? null,
  estimated: rest.estimated ?? 0,
  notReported: rest.notReported ?? 0,
  inputTokens: tokens?.[0] ?? null,
  outputTokens: tokens?.[1] ?? null,
});

const close = (value: number | null, want: number) =>
  expect(value).toBeCloseTo(want, 6);

describe("GET /api/spend over real-shaped records", () => {
  it("the last 7 days: every turn that returned in them, whatever became of its task", async () => {
    const s = await spend("&range=7d");
    // a 2.45 (4 turns) + c 0.10 (1 turn, and one estimated 0.20) + d 2.00 + e 0.50 = 5.05.
    // Tokens in: 1000+400+600+50 + 300+100 + 1500 + 500 = 4450; out: a tenth of it.
    expect(s.spend).toEqual(
      sum(5.05, 7, [4450, 445], { estimatedUsd: 0.2, estimated: 1 }),
    );
    // No turn was recorded with its session's whole total, so the answer says nothing of it.
    expect(s).not.toHaveProperty("ownShares");
    expect(s.days).toBe(7);
    close(s.dailyUsd, 5.05 / 7);
    expect(s.scorers).toEqual({
      cost: sum(0.05, 1, [50, 5]),
      tasks: [ids.a],
    });
  });

  it("the last 7 days: how long the agents worked, on how many days and at which stage", async () => {
    const s = await spend("&range=7d");
    // a: 600 + 300 + 120 seconds. Its judge's turn and the four of c, d and e recorded no time.
    const time = { ms: 1_020_000, toolMs: null, turns: 8, notRecorded: 5 };
    expect(s.agentTime).toEqual({
      ...time,
      // The 3rd to the 6th of March.
      days: 4,
      byStage: [{ stage: "import", ...time }],
    });
    expect(Object.keys(s.definitions)).toContain("agentTime");
  });

  it("the last 7 days: what a completed task and a merged pull request cost", async () => {
    const s = await spend("&range=7d");
    // Completed in the range: a and c. 2.45 + 0.10 = 2.55, for two tasks 1.275.
    expect(s.completed.tasks.toSorted()).toEqual([ids.a, ids.c].toSorted());
    expect(s.completed.cost).toEqual(
      sum(2.55, 5, [2450, 245], { estimatedUsd: 0.2, estimated: 1 }),
    );
    close(s.completed.each, 1.275);
    // Merged in the range: a alone. c has a pull request and no merge; d failed; e runs.
    expect(s.merged.tasks).toEqual([ids.a]);
    expect(s.merged.cost).toEqual(sum(2.45, 4, [2050, 205]));
    close(s.merged.each, 2.45);
    close(s.merged.perThousand, 1000 / 2.45);
    // The three turns that say how long they took: 600 + 300 + 120 seconds.
    expect(s.merged.agentMs).toBe(1_020_000);
    expect(s.merged.agentMsEach).toBe(1_020_000);
  });

  it("the 7 days before: the other merged task, with its turn that reported no cost", async () => {
    const { previous } = await spend("&range=7d");
    expect(previous?.spend).toEqual(sum(3, 1, [2500, 250], { notReported: 1 }));
    expect(previous?.merged.tasks).toEqual([ids.b]);
    close(previous?.merged.each ?? null, 3);
    expect(previous?.scorers).toEqual({ cost: sum(null, 0, null), tasks: [] });
  });

  it("all time: the weeks, each with its spend and its merges", async () => {
    const s = await spend("&range=all");
    expect(s.previous).toBeUndefined();
    // 5.05 this week and 3.00 the week before.
    expect(s.spend).toEqual(
      sum(8.05, 8, [6950, 695], {
        estimatedUsd: 0.2,
        estimated: 1,
        notReported: 1,
      }),
    );
    // From the day of the first turn (25 February) to today (8 March): 12 days.
    expect(s.days).toBe(12);
    close(s.dailyUsd, 8.05 / 12);
    expect(
      s.weeks.map(({ from, spend: of, merged, current }) => [
        from,
        of.usd,
        merged.tasks,
        merged.each,
        current,
      ]),
    ).toEqual([
      ["2026-02-23", 3, [ids.b], 3, false],
      ["2026-03-02", 5.05, [ids.a], 2.45, true],
    ]);
    // Merged: a and b. 2.45 + 3.00 = 5.45, for two 2.725; 1,920 seconds of turns, for two 960.
    close(s.merged.each, 2.725);
    close(s.merged.perThousand, 1000 / 2.725);
    expect(s.merged.agentMs).toBe(1_920_000);
    expect(s.merged.agentMsEach).toBe(960_000);
    // Completed: a, b and c. 2.45 + 3.00 + 0.10 = 5.55, for three 1.85.
    close(s.completed.each, 1.85);
  });
});

describe("GET /api/spend over real-shaped records: what the sums are divided by", () => {
  it("all time: by model as each turn names it, an estimate and a missing cost kept apart", async () => {
    const s = await spend("&range=all");
    expect(s.byModel).toEqual([
      // 1.25 + 0.75 + 3.00 + 2.00 + 0.50.
      { model: OPUS, cost: sum(7.5, 5, [5600, 560]) },
      // The reviewer's 0.40 reported; the implementer's 0.20 estimated and not added to it.
      {
        model: SONNET,
        cost: sum(0.4, 1, [700, 70], { estimatedUsd: 0.2, estimated: 1 }),
      },
      // The scorer's 0.05 and the reporter's 0.10.
      { model: HAIKU, cost: sum(0.15, 2, [150, 15]) },
      { model: LUNA, cost: sum(null, 0, [500, 50], { notReported: 1 }) },
    ]);
  });

  it("all time: rework, the automations and the workers", async () => {
    const s = await spend("&range=all");
    // Sent back once, a alone: its second implementer turn reported 0.75.
    expect(s.rework).toEqual({
      rounds: 1,
      tasks: [ids.a],
      cost: sum(0.75, 1, [600, 60]),
    });
    expect(
      s.byAutomation.map(({ automation, merged }) => [
        automation,
        merged.tasks,
        merged.each,
      ]),
    ).toEqual([
      ["nightly", [ids.b], 3],
      [null, [ids.a], 2.45],
    ]);
    // Over the two merged tasks: the implementer 1.25 + 0.75 + 3.00 = 5.00, for each merge 2.50;
    // the reviewer 0.40 and a turn with no cost, 0.20; the scorer 0.05, 0.025.
    expect(
      s.byWorker.map(({ worker, each, cost }) => [
        worker,
        each,
        cost.notReported,
      ]),
    ).toEqual([
      ["implementer", 2.5, 0],
      ["reviewer", 0.2, 1],
      ["scorer", 0.025, 0],
    ]);
    // The finished tasks a worker had a turn in: the implementer in all four that ended.
    expect(s.byWorker[0]?.tasks).toHaveLength(4);
  });

  it("all time: the most expensive finished tasks, each with its pull request and whether it merged", async () => {
    const s = await spend("&range=all");
    expect(
      s.expensive.map((row) => [
        row.taskId,
        row.cost.usd,
        row.status,
        row.pullRequest?.number,
        row.merged,
        row.model,
        row.models,
      ]),
    ).toEqual([
      [ids.b, 3, "completed", 8, true, OPUS, 2],
      [ids.a, 2.45, "completed", 7, true, OPUS, 3],
      [ids.d, 2, "failed", undefined, false, OPUS, 1],
      [ids.c, 0.1, "completed", 9, false, HAIKU, 2],
    ]);
    expect(s.expensive[1]?.ticket).toBe("X-gift");
    expect(s.expensive[1]?.title).toBe("Add a gift message field to checkout");
    expect(s.expensive[0]?.pullRequest?.url).toBe(
      "https://github.com/example-org/storefront/pull/8",
    );
  });

  it("a renamed task has its newest name among the most expensive, and none once it was taken away", async () => {
    const nameOfA = async () =>
      (await spend("&range=all")).expensive.find(
        ({ taskId }) => taskId === ids.a,
      )?.name;
    const runtime = openRuntime({ env: fixture.env });
    try {
      const rename = (name: string) =>
        renameTask(runtime, ids.a, name, {
          actor: { kind: "person", name: "sam", via: "cli" },
        });
      expect(await nameOfA()).toBeUndefined();
      rename("Gift messages");
      expect(await nameOfA()).toBe("Gift messages");
      rename("");
      expect(await nameOfA()).toBeUndefined();
    } finally {
      await runtime.close();
    }
  });

  it("one worker: the tasks whose last stage turn was its own", async () => {
    const s = await spend("&range=all&worker=reporter");
    expect(s.worker).toBe("reporter");
    // c alone ended on the reporter's turn.
    expect(s.completed.tasks).toEqual([ids.c]);
    expect(s.spend).toEqual(
      sum(0.1, 1, [400, 40], { estimatedUsd: 0.2, estimated: 1 }),
    );
    expect(s.merged.tasks).toEqual([]);
    expect(s.merged.each).toBeNull();
  });

  it("today: nothing returned, and nothing is said to cost zero", async () => {
    const s = await spend("&range=today");
    expect(s.spend).toEqual(sum(null, 0, null));
    expect(s.dailyUsd).toBeNull();
    expect(s.merged.each).toBeNull();
    expect(s.merged.perThousand).toBeNull();
    expect(s.expensive).toEqual([]);
  });
});

describe("the tasks one automation started", () => {
  it("one automation: the tasks it started, on their own and with a worker's", async () => {
    const s = await spend("&range=all&automation=nightly");
    expect(s.automation).toBe("nightly");
    expect(s.automations).toEqual(["nightly"]);
    // b alone was started by it: 3.00 of its first turn, and one turn that reported nothing.
    expect(s.spend).toEqual(sum(3, 1, [2500, 250], { notReported: 1 }));
    expect(s.completed.tasks).toEqual([ids.b]);
    expect(s.merged.tasks).toEqual([ids.b]);
    expect(s.byAutomation.map(({ automation }) => automation)).toEqual([
      "nightly",
    ]);
    // What can be chosen does not shrink with the choice.
    expect(s.workers).toEqual((await spend("&range=all")).workers);
    const both = await spend("&range=all&automation=nightly&worker=reporter");
    expect(both).toMatchObject({ automation: "nightly", worker: "reporter" });
    expect(both.spend).toEqual(sum(null, 0, null));
    expect((await spend("&automation=nobody")).completed.tasks).toEqual([]);
  });

  it("the numbers beside it are narrowed to one automation by the same rule", async () => {
    const numbers = (query: string) =>
      json<NumbersResponse>(
        port,
        `/api/numbers?factory=${factory}&range=all${query}`,
      );
    const all = await numbers("");
    expect(all.automation).toBeUndefined();
    expect(all.automations).toEqual(["nightly"]);
    const one = await numbers("&automation=nightly");
    expect(one).toMatchObject({ automation: "nightly", tasks: 1 });
    expect(one.total.completed.tasks).toEqual([ids.b]);
    expect([one.automations, one.workers]).toEqual([
      all.automations,
      all.workers,
    ]);
    expect((await numbers("&automation=nobody")).tasks).toBe(0);
  });
});

describe("GET /api/spend: what it takes and refuses", () => {
  it("needs a factory, and one it knows", async () => {
    expect((await http(port, "/api/spend")).status).toBe(400);
    expect((await http(port, "/api/spend?factory=nope")).status).toBe(404);
  });

  it("refuses a range it does not know", async () => {
    const reply = await http(port, `/api/spend?factory=${factory}&range=year`);
    expect(reply.status).toBe(400);
  });

  it("answers the fixture's own factories, with the definitions of its numbers", async () => {
    for (const { id } of Object.values(fixture.manifest.factories)) {
      const s = await json<SpendResponse>(
        port,
        `/api/spend?factory=${id}&range=all`,
      );
      expect(s.factory).toBe(id);
      expect(Object.keys(s.definitions)).toContain("mergedCost");
      // Sent back as often as the task list says of the same tasks, the finished ones.
      const { tasks } = await json<TasksResponse>(
        port,
        `/api/tasks?factory=${id}`,
      );
      const back = tasks.filter(
        ({ finishedAt, rework }) => finishedAt !== undefined && rework > 0,
      );
      expect(s.rework.rounds).toBe(back.reduce((n, t) => n + t.rework, 0));
      expect(s.rework.tasks).toEqual(back.map((t) => t.id).toSorted());
      // The fixture's factories have no landing stage: no merge is recorded, and none is made up.
      expect(s.merged.tasks).toEqual([]);
      expect(s.merged.each).toBeNull();
    }
  });

  it("is a GET-only route", async () => {
    const reply = await http(port, `/api/spend?factory=${factory}`, {
      method: "POST",
    });
    expect(reply.status).toBe(405);
  });
});
