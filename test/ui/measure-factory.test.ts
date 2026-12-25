/**
 * `GET /api/measure` with what the new control room's Scorers and Benchmarks pages read besides:
 * each scorer's last twelve weeks; with `?factory=<id>`, what that factory's files say (how each
 * scorer scores, the suites with their tasks and commits); and on a run's row when it ended and
 * what it cost. All of it is optional: without `?factory=` the answer has what it had.
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import type { MeasureResponse } from "../../src/ui/server/api-types.js";
import { readBenchReport } from "../../src/ui/server/bench-report.js";
import {
  scoredOf,
  weeklyOf,
  WEEKS,
} from "../../src/ui/server/measure-index.js";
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
      // These marks name no task: they count as of one.
      tasks: 1,
    });
    expect(weeks.at(-2)).toMatchObject({ verdicts: 1, passRate: 1 });
    expect(weeks[0]).toMatchObject({ verdicts: 0, passed: 0, passRate: null });
    expect(weeks.reduce((sum, week) => sum + week.verdicts, 0)).toBe(3);
  });

  it("count a task once however often it was scored in the week, by scorer and over all of them", () => {
    const today = Date.UTC(2026, 2, 8);
    const mark = (taskId: string, daysAgo = 0) => ({
      at: today - daysAgo * DAY,
      passed: true,
      taskId,
    });
    const first = [mark("t-a"), mark("t-a"), mark("t-b"), mark("t-a", 7)];
    expect(weeklyOf(first, today).at(-1)).toMatchObject({
      verdicts: 3,
      tasks: 2,
    });
    const scored = scoredOf([...first, mark("t-b"), mark("t-c")], today);
    expect(scored).toHaveLength(WEEKS);
    expect(scored.at(-1)).toEqual({
      from: "2026-03-02T00:00:00.000Z",
      tasks: 3,
    });
    // A task scored in two weeks counts in each.
    expect(scored.at(-2)?.tasks).toBe(1);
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
      expect(counted).toBe(scorer.grades?.verdicts ?? 2);
      // Weeks of a scorer that is not validated have neither passes nor a rate.
      for (const week of scorer.weekly ?? [])
        expect("passed" in week || "passRate" in week).toBe(scorer.validated);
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
    // The file by its name in the factory's folder, never a path of this machine, and its rubric.
    expect(quality?.config?.file).toMatch(/^scorers\/[^/]+\/scorer\.md$/);
    expect(quality?.config?.rubric?.length).toBeGreaterThan(0);
    // What the row had, it still has.
    expect(quality?.grades?.verdicts).toBe(2);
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
          {
            name: "careful",
            overrides: "implementer: fixture-careful",
            parts: [{ worker: "implementer", model: "fixture-careful" }],
          },
          {
            name: "thrifty",
            overrides: "implementer: fixture-thrifty",
            parts: [{ worker: "implementer", model: "fixture-thrifty" }],
          },
          {
            name: "fast",
            overrides: "implementer: fixture-fast",
            parts: [{ worker: "implementer", model: "fixture-fast" }],
          },
        ],
        tasks: [
          {
            slug: "hello",
            title: "Write a hello page",
            checks: 1,
            refs: [],
            state: expect.objectContaining({ task: "hello", triedBy: [] }),
          },
          {
            slug: "greeting",
            title: "Write a greeting for a new reader",
            checks: 1,
            refs: [],
            state: expect.objectContaining({ task: "greeting", triedBy: [] }),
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
    expect(body).not.toMatch(/"(secrets|mcpServers)"/);
  });
});

describe("what the pages show of a task and of a trial", () => {
  it("a verdict of the factory asked for has the first line of its task's request", async () => {
    const m = await measure(`?factory=${docs()}`);
    const mine = m.scorers.filter((s) => s.factory.id === docs());
    const verdicts = mine.flatMap((s) => s.grades?.last ?? []);
    expect(verdicts.length).toBeGreaterThan(0);
    for (const verdict of verdicts) expect(verdict.title).toMatch(/\S/);
    // Without `?factory=` no task is looked up.
    const plain = await measure();
    expect(
      plain.scorers
        .flatMap((s) => s.grades?.last ?? [])
        .some((v) => "title" in v),
    ).toBe(false);
  });

  it("the weeks of the factory asked for say how many tasks were scored", async () => {
    const m = await measure(`?factory=${docs()}`);
    expect(m.tasksScored).toHaveLength(WEEKS);
    const tasks = (m.tasksScored ?? []).reduce((sum, w) => sum + w.tasks, 0);
    expect(tasks).toBeGreaterThan(0);
    expect((await measure()).tasksScored).toBeUndefined();
  });

  it("a trial says that the judge graded it and never what it said", async () => {
    const { run } = await measure();
    const trials = (run?.cells ?? []).flatMap((cell) => cell.trials);
    const judged = trials.filter((t) => t.judge === "graded");
    expect(judged.length).toBe(run?.judge.verdicts);
    for (const t of trials.filter((one) => !judged.includes(one)))
      expect(t.judge ?? "not run").toMatch(/^not run/);
  });
});

describe("a run in the list", () => {
  it("says when it ended and what its configurations cost together", async () => {
    const m = await measure();
    const [row] = m.runs;
    const run = m.run;
    if (row === undefined || run === undefined) throw new Error("no run");
    expect(row.endedAt).toBe(run.endedAt);
    expect(row.suiteSlug).toBe(run.suite.slug);
    const costs = run.configurations.flatMap(({ costUsd }) =>
      costUsd === null ? [] : [costUsd],
    );
    expect(costs.length).toBeGreaterThan(0);
    expect(row.costUsd).toBeCloseTo(
      costs.reduce((sum, cost) => sum + cost, 0),
      10,
    );
  });

  it("the answer marks the trial of a report whose check ran into its time limit, and no other", async () => {
    const before = await measure();
    const runId = before.run?.runId;
    if (runId === undefined) throw new Error("no run");
    expect(JSON.stringify(before.run)).not.toContain("timedOut");
    // The fixture's own report, with a check of its first trial said to have timed out.
    const [file] = readdirSync(fixture.manifest.home, { recursive: true })
      .map(String)
      .filter((name) => name.endsWith(join(runId, "report.json")));
    if (file === undefined) throw new Error("no report of the run");
    const path = join(fixture.manifest.home, file);
    const was = readFileSync(path, "utf8");
    const report: unknown = JSON.parse(was);
    const trials = z
      .object({ trials: z.array(z.looseObject({})) })
      .parse(report);
    const [first, ...rest] = trials.trials;
    writeFileSync(
      path,
      JSON.stringify({
        ...trials,
        ...z.looseObject({}).parse(report),
        trials: [{ ...first, checks: [{ timedOut: true }] }, ...rest],
      }),
    );
    try {
      const { run } = await measure(`?run=${runId}`);
      const marked = (run?.cells ?? [])
        .flatMap((cell) => cell.trials)
        .filter((trial) => trial.timedOut !== undefined);
      expect(marked.map((trial) => trial.timedOut)).toEqual([true]);
    } finally {
      writeFileSync(path, was);
    }
  });

  it("a trial whose check ran into its time limit says so; a report without checks says nothing", () => {
    const report = readBenchReport({
      trials: [
        { trial: 1, checks: [{ timedOut: false }, { timedOut: true }] },
        { trial: 2, checks: [{ timedOut: false }] },
        { trial: 3 },
        { trial: 4, checks: "not a list" },
      ],
    });
    expect(
      report?.trials.map((one) => one.checks.some((c) => c.timedOut)),
    ).toEqual([true, false, false, false]);
  });
});
