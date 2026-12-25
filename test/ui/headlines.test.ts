/**
 * `GET /api/headlines` over the fixture home and the factory of `spend-home.ts`, whose figures are
 * summed here by hand: the numbers of each factory are those the Metrics page reads for 30 days,
 * the logs are read once, and a factory that cannot be read is counted as such and never as zero.
 */
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Store } from "../../src/exec/store.js";
import type { NumbersResponse } from "../../src/ui/server/api-types.js";
import type { HeadlinesResponse } from "../../src/ui/server/api/headlines-types.js";
import type { SpendResponse } from "../../src/ui/server/api/spend-types.js";
import {
  FIXTURE_HOOK_MS,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
} from "./helpers.js";
import { writeSpendHome } from "./spend-home.js";

const MINUTE = 60_000;

let fixture: Fixture;
let ui: Running;
let port: number;
let factory: string;

beforeAll(async () => {
  fixture = await makeFixture();
  ({ factory } = await writeSpendHome(fixture));
  ui = await serve(fixture);
  port = ui.server.port;
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const headlines = (at = port) => json<HeadlinesResponse>(at, "/api/headlines");
const ofFactory = (h: HeadlinesResponse, id: string) => {
  const found = h.factories.find((one) => one.id === id);
  if (found === undefined) throw new Error(`no numbers of ${id}`);
  return found;
};

describe("GET /api/headlines", () => {
  it("one factory: what each merge cost, how many there were, and the median time", async () => {
    const h = await headlines();
    const one = ofFactory(h, factory);
    // a and b merged: (2.45 + 3.00) / 2, and one turn of b reported nothing.
    expect(one.shipped).toBe(2);
    expect(one.mergedCost.each).toBe(2.725);
    expect(one.mergedCost.cost).toMatchObject({ usd: 5.45, notReported: 1 });
    // a took 3 h 1 min, b and c 2 h 1 min each.
    expect(one.completed).toBe(3);
    expect(one.medianMs).toBe(121 * MINUTE);
    expect(h.range).toMatchObject({ kind: "30d" });
  });

  it("the line has 30 days, each over the seven that end with it, and a gap where nothing merged", async () => {
    const { days } = ofFactory(await headlines(), factory);
    expect(days).toHaveLength(30);
    // The last is Sunday 8 March, so a day of February is 8 more than its distance from the 28th.
    const on = (month: number, day: number) =>
      days[29 - (month === 3 ? 8 - day : 36 - day)];
    expect(on(2, 24)).toEqual({ shipped: 0, mergedCost: null, medianMs: null });
    expect(on(2, 25)).toEqual({
      shipped: 1,
      mergedCost: 3,
      medianMs: 121 * MINUTE,
    });
    expect(on(3, 3)).toMatchObject({ shipped: 2, mergedCost: 2.725 });
    // b, of 25 February, is a week ago on 4 March.
    expect(on(3, 4)).toMatchObject({ shipped: 1, mergedCost: 2.45 });
    expect(on(3, 8)).toMatchObject({ shipped: 1, mergedCost: 2.45 });
  });

  it("each factory, and all together, has the numbers Metrics reads for 30 days", async () => {
    const h = await headlines();
    expect(h.factories).toHaveLength(4);
    expect(h.notRead).toBe(0);
    for (const { id, ...one } of h.factories) {
      const [spend, numbers] = await Promise.all([
        json<SpendResponse>(port, `/api/spend?factory=${id}&range=30d`),
        json<NumbersResponse>(port, `/api/numbers?factory=${id}&range=30d`),
      ]);
      expect(one.shipped).toBe(spend.merged.tasks.length);
      expect(one.mergedCost).toEqual({
        each: spend.merged.each,
        cost: spend.merged.cost,
      });
      expect(one.medianMs).toBe(numbers.total.timeToCompletion.median.value);
      expect(one.completed).toBe(numbers.total.completed.value);
      expect(h.definitions["mergedCost"]).toBe(spend.definitions["mergedCost"]);
      expect(h.definitions["merged"]).toBe(spend.definitions["merged"]);
      expect(h.definitions["ttcMedian"]).toBe(numbers.definitions["ttcMedian"]);
    }
    const all = await json<NumbersResponse>(port, "/api/numbers?range=30d");
    expect(h.total?.medianMs).toBe(all.total.timeToCompletion.median.value);
    expect(h.total?.shipped).toBe(2);
    expect(h.total?.mergedCost.each).toBe(2.725);
  });

  it("nothing merged: none shipped, and no cost rather than one of zero", async () => {
    const h = await headlines();
    const { storefront } = fixture.manifest.factories;
    const one = ofFactory(h, storefront.id);
    expect(one.shipped).toBe(0);
    expect(one.mergedCost.each).toBeNull();
    expect(one.days.every(({ mergedCost }) => mergedCost === null)).toBe(true);
  });

  it("reads each log once: a second request asks the store for no event", async () => {
    await headlines();
    const read = vi.spyOn(Store.prototype, "rawEvents");
    try {
      await headlines();
      expect(read).not.toHaveBeenCalled();
    } finally {
      read.mockRestore();
    }
  });

  it("a factory that cannot be read has no numbers, and is said to be missing from the total", async () => {
    const { docs } = fixture.manifest.factories;
    const setVersion = (version: number) => {
      const home = join(fixture.manifest.home, "factories", docs.id);
      const db = new DatabaseSync(join(home, "state.db"));
      db.exec(`UPDATE schema_version SET version = ${version}`);
      db.close();
    };
    setVersion(99);
    const other = await serve(fixture);
    try {
      const h = await headlines(other.server.port);
      expect(h.notRead).toBe(1);
      expect(h.factories.map(({ id }) => id)).not.toContain(docs.id);
      expect(h.total?.shipped).toBe(2);
    } finally {
      await other.close();
      setVersion(1);
    }
  });
});
