/**
 * The ceilings and the time steps of .github/workflows/ci.yml are what quality/pins/time.json
 * says. The workflow cannot be read by the script that checks the budget, so this test holds the
 * two together: a ceiling raised in the workflow alone fails here, and so does a job without one,
 * a test step that writes no report, and a job that no longer checks its suite's time.
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import { z } from "zod";
import {
  parsePins,
  SUITE_NAMES,
  SUITES,
  type Suite,
} from "../../quality/time-budget.ts";

const REPORT = "vitest-report.json";

function read(path: string): string {
  return readFileSync(
    fileURLToPath(new URL(`../../${path}`, import.meta.url)),
    "utf8",
  );
}

const Step = z.object({
  name: z.string().optional(),
  run: z.string().optional(),
  if: z.string().optional(),
  "timeout-minutes": z.number().optional(),
  env: z.record(z.string(), z.string()).optional(),
});

const Workflow = z.object({
  jobs: z.record(
    z.string(),
    z.object({
      "timeout-minutes": z.number().optional(),
      steps: z.array(Step),
    }),
  ),
});

const pins = parsePins(read("quality/pins/time.json"));
const workflow = Workflow.parse(parse(read(".github/workflows/ci.yml")));
const suites = Object.keys(SUITES).filter((name): name is Suite =>
  Object.hasOwn(SUITES, name),
);

function stepsOf(job: string): z.infer<typeof Step>[] {
  return workflow.jobs[job]?.steps ?? [];
}

/** Whether the step runs tests that write the JSON report the time step reads. */
function writesReport(step: z.infer<typeof Step>): boolean {
  const run = step.run ?? "";
  if (step.env?.["OFS_TEST_REPORT"] === REPORT) return run === "npm run check";
  return (
    run.startsWith("npx vitest run ") &&
    run.includes(" --reporter=json ") &&
    run.includes(` --outputFile.json=${REPORT}`)
  );
}

describe("the ceilings of the CI jobs", () => {
  it("every job has the ceiling the pin file gives it, and the pin file names no other job", () => {
    const inWorkflow = Object.fromEntries(
      Object.entries(workflow.jobs).map(([name, job]) => [
        name,
        job["timeout-minutes"],
      ]),
    );
    const pinned = Object.fromEntries(
      Object.entries(pins.jobs).map(([name, { minutes }]) => [name, minutes]),
    );
    expect(inWorkflow).toEqual(pinned);
  });

  it("the step that runs a job's tests has its own ceiling, and no other step has one", () => {
    for (const [name, { minutes, testsMinutes }] of Object.entries(pins.jobs)) {
      const limited = stepsOf(name).filter(
        (step) => step["timeout-minutes"] !== undefined,
      );
      if (testsMinutes === undefined) {
        expect(limited, name).toEqual([]);
        continue;
      }
      expect(limited, name).toHaveLength(1);
      expect(limited[0]?.["timeout-minutes"], name).toBe(testsMinutes);
      expect(limited[0] && writesReport(limited[0]), name).toBe(true);
      // The step ends first, as a failure, so that the steps after it still run.
      expect(testsMinutes, name).toBeLessThan(minutes);
    }
  });
});

describe("the time step of each suite", () => {
  it("every suite has pins and a job", () => {
    expect(suites).toEqual(SUITE_NAMES);
    for (const suite of suites) {
      const job = pins.suites[suite].job;
      expect(pins.jobs[job]?.testsMinutes, suite).toBeDefined();
    }
    const jobs = suites.map((suite) => pins.suites[suite].job);
    expect(new Set(jobs).size).toBe(jobs.length);
  });

  it("runs after the tests of the suite's job, whether they passed or not", () => {
    for (const suite of suites) {
      const steps = stepsOf(pins.suites[suite].job);
      const command = `node quality/time.ts check ${suite} ${REPORT}`;
      const checks = steps.filter((step) =>
        (step.run ?? "").includes("quality/time.ts"),
      );
      expect(checks, suite).toHaveLength(1);
      expect(checks[0]?.run, suite).toBe(command);
      expect(checks[0]?.if, suite).toBe("always()");
      const tests = steps.findIndex(writesReport);
      expect(tests, suite).toBeGreaterThanOrEqual(0);
      expect(steps.findIndex((step) => step.run === command)).toBeGreaterThan(
        tests,
      );
    }
  });

  it("a suite's whole budget fits under the ceiling of a job that runs its files one by one", () => {
    // The browser suite runs one file at a time, so its files added up are time waited: the
    // budget must say no before the ceiling does, and name the files.
    const { totalSeconds, job } = pins.suites.browser;
    expect(totalSeconds).toBeLessThan((pins.jobs[job]?.testsMinutes ?? 0) * 60);
  });
});
