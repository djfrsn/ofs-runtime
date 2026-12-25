/**
 * `GET /api/numbers?split=worker` over the home of `spend-home.ts`, where each task has what its
 * turns reported beside it: the split by worker says what it said before each worker's own turns
 * were added beside it, and those are the sums written out here by hand.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { NumbersResponse } from "../../src/ui/server/api-types.js";
import {
  FIXTURE_HOOK_MS,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";
import { writeSpendHome } from "./spend-home.js";

let fixture: Fixture;
let ui: Running;
let factory: string;
/** The tasks of `spend-home.ts`, by the letter the sums call them. */
let ids: Record<"a" | "b" | "c" | "d" | "e", string>;

beforeAll(async () => {
  fixture = await makeFixture();
  ({ factory, ids } = await writeSpendHome(fixture));
  ui = await serve(fixture);
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const numbers = (query: string) =>
  json<NumbersResponse>(
    ui.server.port,
    `/api/numbers?factory=${factory}&range=30d${query}`,
  );

/** An answer as text, each task by its letter and in their order: an id is another one in every run. */
function lettered(
  answer: Pick<NumbersResponse, "split" | "tasks" | "total" | "groups">,
): string {
  const letters = new Map(
    Object.entries(ids).map(([letter, id]) => [id, `task ${letter}`]),
  );
  const named = (_key: string, value: unknown) =>
    Array.isArray(value) && value.every((one) => letters.has(one))
      ? value.map((one) => letters.get(one)).toSorted()
      : value;
  return `${JSON.stringify(answer, named, 2)}\n`;
}

describe("GET /api/numbers?split=worker", () => {
  it("groups whole tasks by the worker of their last stage turn, as it was recorded before", async () => {
    const { split, tasks, total, groups } = await numbers("&split=worker");
    await expect(lettered({ split, tasks, total, groups })).toMatchFileSnapshot(
      "recorded/numbers-split-worker.json",
    );
  });

  it("says beside them what each worker's own turns were, of the tasks still running too", async () => {
    const { workerTurns, definitions } = await numbers("&split=worker");
    expect(
      workerTurns?.map(({ worker, tasks, turns, each, cost }) => [
        worker,
        tasks,
        turns,
        each,
        cost.estimated + cost.notReported,
      ]),
    ).toEqual([
      // 1.25 + 0.75 (a) + 3.00 (b) + an estimate (c) + 2.00 (d) + 0.50 (e) = 7.50, over 5 tasks.
      ["implementer", Object.values(ids).toSorted(), 6, 1.5, 1],
      // 0.40 (a), and a turn that reported nothing (b).
      ["reviewer", [ids.a, ids.b].toSorted(), 2, 0.2, 1],
      ["reporter", [ids.c], 1, 0.1, 0],
    ]);
    expect(definitions["workerTurns"]).toContain("took turns in");
    expect(definitions["workerTurnsCost"]).toContain("own turns");
  });

  it("narrows them as it narrows the tasks, and leaves them out of any other split", async () => {
    const narrowed = await numbers("&split=worker&automation=nightly");
    // Task b alone was started by it.
    expect(narrowed.workerTurns?.map(({ tasks }) => tasks)).toEqual([
      [ids.b],
      [ids.b],
    ]);
    expect(await numbers("&split=model")).not.toHaveProperty("workerTurns");
  });
});
