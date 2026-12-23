/**
 * `GET /api/measure` with what the new control room's Scorers and Benchmarks pages read besides:
 * each scorer's last twelve weeks; with `?factory=<id>`, what that factory's files say (how each
 * scorer scores, the suites with their tasks and commits); and on a run's row when it ended and
 * what it cost. All of it is optional: without `?factory=` the answer has what it had.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MeasureResponse } from "../../src/ui/server/api-types.js";
import { weeklyOf, WEEKS } from "../../src/ui/server/measure-index.js";
import {
  FIXTURE_HOOK_MS,
  type Fixture,
  json,
  makeFixture,
  type Running,
  serve,
} from "./helpers.js";

let fixture: Fixture;
let ui: Running;

beforeAll(async () => {
  fixture = await makeFixture();
  ui = await serve(fixture);
}, FIXTURE_HOOK_MS);

afterAll(async () => {
  await ui?.close();
  fixture?.cleanup();
});

const measure = (query = ""): Promise<MeasureResponse> =>
  json<MeasureResponse>(ui.server.port, `/api/measure${query}`);
const docs = () => fixture.manifest.factories.docs.id;

const DAY = 86_400_000;

describe("a scorer's weeks", () => {
  it("are twelve of seven days, the last ending with today, and a week without a verdict has no rate", () => {
    const today = Date.UTC(2026, 2, 8);
    const weeks = weeklyOf(
      [
        { at: today + DAY - 1, passed: true },
        { at: today - 6 * DAY, passed: false },
        { at: today - 7 * DAY, passed: true },
        // Older than twelve weeks, the day after today, and a time that does not read.
        { at: today - 12 * 7 * DAY, passed: true },
        { at: today + DAY, passed: true },
        { at: Number.NaN, passed: true },
      ],
      today,
    );
    expect(weeks).toHaveLength(WEEKS);
    expect(weeks.at(-1)).toEqual({
      from: "2026-03-02T00:00:00.000Z",
      verdicts: 2,
      passed: 1,
      passRate: 0.5,
    });
    expect(weeks.at(-2)).toMatchObject({ verdicts: 1, passRate: 1 });
    expect(weeks[0]).toMatchObject({ verdicts: 0, passed: 0, passRate: null });
    expect(weeks.reduce((sum, week) => sum + week.verdicts, 0)).toBe(3);
  });

  it("come with every scorer, and count the verdicts the row counts", async () => {
    const { scorers } = await measure();
    expect(scorers.length).toBeGreaterThan(0);
    for (const scorer of scorers) {
      expect(scorer.weekly).toHaveLength(WEEKS);
      const counted = (scorer.weekly ?? []).reduce(
        (sum, week) => sum + week.verdicts,
        0,
      );
      expect(counted).toBe(scorer.verdicts);
    }
  });
});

describe("GET /api/measure?factory=<id>", () => {
  it("without it the answer has no suites and no scorer says how it scores", async () => {
    const m = await measure();
    expect(m.suites).toBeUndefined();
    expect(m.scorers.every((scorer) => scorer.config === undefined)).toBe(true);
  });

  it("says how each scorer of that factory scores, as its file has it", async () => {
    const m = await measure(`?factory=${docs()}`);
    const quality = m.scorers.find((s) => s.slug === "docs-quality");
    expect(quality?.config).toMatchObject({
      description: "Whether the change is correct and verified.",
      samplingRate: 100,
      target: { kind: "workers", names: ["implementer"] },
      passingScore: 0.75,
      minSamples: 1,
      minAgreement: 0.5,
    });
    expect(quality?.config?.labels.map((label) => label.value)).toEqual([
      "solid",
      "weak",
    ]);
    expect(quality?.config?.rubricDigest).toMatch(/^[0-9a-f]{16,}$/);
    // What the row had, it still has.
    expect(quality?.verdicts).toBe(2);
    // The thresholds a scorer does not set are the defaults.
    const clarity = m.scorers.find((s) => s.slug === "clarity");
    expect(clarity?.config).toMatchObject({
      minSamples: 20,
      minAgreement: 0.8,
    });
  });

  it("gives its suites with their configurations, their tasks and the command that runs each", async () => {
    const m = await measure(`?factory=${docs()}`);
    expect(m.suites).toEqual([
      {
        slug: "smoke",
        name: "Smoke",
        description: "Two tiny exercises, three configurations.",
        target: "worker implementer",
        judgeModel: "fixture-judge",
        configurations: [
          { name: "careful", overrides: "implementer: fixture-careful" },
          { name: "thrifty", overrides: "implementer: fixture-thrifty" },
          { name: "fast", overrides: "implementer: fixture-fast" },
        ],
        tasks: [
          { slug: "hello", title: "Write a hello page", checks: 1, refs: [] },
          {
            slug: "greeting",
            title: "Write a greeting for a new reader",
            checks: 1,
            refs: [],
          },
        ],
        command: "ofs bench smoke",
      },
    ]);
  });

  it("a factory without suites has none, and one that is not registered is not read", async () => {
    const shop = await measure(
      `?factory=${fixture.manifest.factories.storefront.id}`,
    );
    expect(shop.suites).toEqual([]);
    const unknown = await measure("?factory=no-such-factory");
    expect(unknown.suites).toBeUndefined();
    expect(unknown.scorers.length).toBeGreaterThan(0);
  });

  it("carries no path of this machine, no secret's name and no server of a scorer", async () => {
    const body = JSON.stringify(await measure(`?factory=${docs()}`));
    expect(body).not.toContain(fixture.manifest.home);
    expect(body).not.toMatch(/\/Users\/|\/home\/[a-z]/);
    expect(body).not.toMatch(/"(secrets|mcpServers|file|rubric)"/);
  });
});

describe("a run in the list", () => {
  it("says when it ended and what its configurations cost together", async () => {
    const m = await measure();
    const [row] = m.runs;
    const run = m.run;
    if (row === undefined || run === undefined) throw new Error("no run");
    expect(row.endedAt).toBe(run.endedAt);
    const costs = run.configurations.flatMap(({ costUsd }) =>
      costUsd === null ? [] : [costUsd],
    );
    expect(costs.length).toBeGreaterThan(0);
    expect(row.costUsd).toBeCloseTo(
      costs.reduce((sum, cost) => sum + cost, 0),
      10,
    );
  });
});
