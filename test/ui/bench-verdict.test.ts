/**
 * The verdict of one report from the command line and from `GET /api/measure`: the same numbers and
 * the same words, however often it is read; and what a report without one, or with a broken one,
 * gives.
 */
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import { renderMarkdown } from "../../src/measure/report.js";
import type { MeasureResponse } from "../../src/ui/server/api-types.js";
import {
  CLEAR,
  judged,
  refuse,
  reportOf,
  trialAt,
} from "../measure/verdict-kit.js";
import { cli } from "../runtime/helpers.js";
import {
  FIXTURE_HOOK_MS,
  json,
  makeFixture,
  serve,
  type Fixture,
  type Running,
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

/** Writes the file of a run of this id, and gives its folder. */
function put(runId: string, text: string): string {
  const { home, factories } = fixture.manifest;
  const dir = join(home, "factories", factories.docs.id, "bench/runs", runId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "report.json"), text);
  return dir;
}

const runOf = async (runId: string) =>
  (await json<MeasureResponse>(ui.server.port, `/api/measure?run=${runId}`))
    .run;

const report = (() => {
  const made = reportOf(CLEAR, {
    run: {
      name: "nightly",
      kind: "comparison",
      factory: { commit: "b0b4634".padEnd(40, "0"), branch: "main" },
      state: "succeeded",
      missing: 0,
    },
  });
  refuse(trialAt(made, "small", "task-1"));
  for (const trial of made.trials) {
    trial.judge = { validated: false, graded: true };
    trial.limits = { agentSeconds: 3600, checkSeconds: {} };
  }
  return judged(made);
})();

it("AC8: the command line and the page's read give the verdict of the report, each time the same", async () => {
  const dir = put(report.runId, JSON.stringify(report));
  try {
    const { home } = fixture.manifest;
    const ask = (...args: string[]) =>
      cli(["bench", "report", report.runId, ...args], { home, cwd: home });
    const [text, again, asJson] = [
      await ask(),
      await ask(),
      await ask("--json"),
    ];
    expect(text.code, text.err).toBe(0);
    expect(again.out).toBe(text.out);
    expect(JSON.parse(asJson.out).verdict).toEqual(report.verdict);
    const run = await runOf(report.runId);
    expect(run?.verdict).toEqual(report.verdict);
    expect((await runOf(report.runId))?.verdict).toEqual(run?.verdict);
    // The page draws these sentences; the command line prints the very same.
    for (const said of [
      run?.verdict?.recommendation?.text,
      run?.verdict?.recommendation?.efficient.text,
      run?.verdict?.recommendation?.cheapest.text,
      run?.verdict?.summary,
      run?.verdict?.overall,
      run?.verdict?.check,
    ]) {
      expect(said).toBeDefined();
      expect(text.out).toContain(said);
    }
    expect(text.out).toBe(renderMarkdown(report));
    expect(run).toMatchObject({
      commit: report.run?.factory.commit,
      branch: "main",
      limitSeconds: 3600,
    });
    // AC6: whether the judge graded a trial, and nothing of what it said.
    expect(JSON.stringify(run)).not.toMatch(/"(grade|quality)"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("a report without a verdict, or with one that is not whole, opens without one", async () => {
  const { verdict, ...older } = report;
  for (const other of [
    older,
    { ...older, verdict: { summary: verdict?.summary } },
  ]) {
    const dir = put(report.runId, JSON.stringify(other));
    try {
      const run = await runOf(report.runId);
      expect(run?.configurations).toHaveLength(3);
      expect(run?.verdict).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

it("AC7: the run of the fixture, of two tasks, was worked out at its end and names nothing", async () => {
  const { run } = await json<MeasureResponse>(ui.server.port, "/api/measure");
  expect(run?.verdict?.recommendation).toBeUndefined();
  expect(run?.verdict?.why).toMatch(
    /^The run has 2 tasks and 1 trial for each\./,
  );
  expect(run?.verdict?.configurations.map(({ name }) => name)).toEqual([
    "careful",
    "thrifty",
    "fast",
  ]);
});
