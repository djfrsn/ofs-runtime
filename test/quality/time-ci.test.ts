/**
 * The ceilings and the time steps of .github/workflows/ci.yml are what quality/pins/time.json
 * says. The workflow cannot be read by the script that checks the budget, so this test holds the
 * two together: a ceiling raised in the workflow alone fails here, and so does a job without one,
 * a test step that writes no report, and a job that no longer checks its suite's time. A suite
 * whose job is spread over runners and gathered by a second job is checked there, once, from the
 * reports of all of them.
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
/** The suite whose job is a matrix of shards, and the job that gathers them. */
const GATHERED = { suite: "browser", job: "test-browser" } as const;
/** A shard's number and how many there are, as the workflow writes them. */
const SHARD = ["$", "{{ matrix.shard }}"].join("");
const SHARDS = ["$", "{{ strategy.job-total }}"].join("");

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
  with: z.record(z.string(), z.unknown()).optional(),
});

const Workflow = z.object({
  jobs: z.record(
    z.string(),
    z.object({
      "timeout-minutes": z.number().optional(),
      needs: z.string().optional(),
      strategy: z
        .object({ matrix: z.object({ shard: z.array(z.number()) }) })
        .optional(),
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
    for (const suite of suites.filter((name) => name !== GATHERED.suite)) {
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

  it("of a suite spread over runners is in the job that gathers them: every shard keeps its report, and the reports are checked as one", () => {
    const { suite, job } = GATHERED;
    const tests = pins.suites[suite].job;
    const shards = workflow.jobs[tests]?.strategy?.matrix.shard ?? [];
    expect(shards.length).toBeGreaterThan(1);
    // Each runner takes its share of the files, writes a report and keeps it, passed or not.
    const run = stepsOf(tests).find(writesReport)?.run ?? "";
    expect(run).toContain(` --shard=${SHARD}/${SHARDS} `);
    expect(
      stepsOf(tests).filter((step) => (step.run ?? "").includes("time.ts")),
    ).toEqual([]);
    const kept = stepsOf(tests).find((step) => step.with?.["path"] === REPORT);
    expect(kept?.if).toBe("always()");
    expect(kept?.with?.["name"]).toBe(`vitest-report-${suite}-${SHARD}`);
    // The job that gathers them runs whatever became of the shards, and its three steps are in
    // this order: fetch every shard's report, make one of them, hold that one against the pins.
    expect(workflow.jobs[job]?.needs).toBe(tests);
    const steps = stepsOf(job).map((step) => step.run ?? "");
    const fetch = steps.findIndex(
      (text) =>
        text.startsWith("gh run download ") &&
        text.includes(
          ` --pattern 'vitest-report-${suite}-*' --dir shard-reports`,
        ),
    );
    const merge = steps.indexOf(
      `node quality/time.ts merge ${REPORT} shard-reports/*/${REPORT}`,
    );
    const check = steps.indexOf(
      `node quality/time.ts check ${suite} ${REPORT}`,
    );
    expect(fetch).toBeGreaterThanOrEqual(0);
    expect(merge).toBeGreaterThan(fetch);
    expect(check).toBeGreaterThan(merge);
    expect(stepsOf(job)[merge]?.if).toBe("always()");
    expect(stepsOf(job)[check]?.if).toBe("always()");
    expect(steps.filter((text) => text.includes("time.ts check"))).toHaveLength(
      1,
    );
    // And it fails when a shard did, after the time was checked.
    const required = steps.indexOf('test "$BROWSER_RESULT" = success');
    expect(required).toBeGreaterThan(check);
    expect(stepsOf(job)[required]?.if).toBe("always()");
  });

  it("a suite's whole budget fits under the ceilings of the runners that share its files, each running its own one by one", () => {
    // A runner of the browser suite runs one file at a time, so its files added up are time
    // waited: the budget must say no before the ceilings do, and name the files.
    const { totalSeconds, job } = pins.suites.browser;
    const shards = workflow.jobs[job]?.strategy?.matrix.shard.length ?? 1;
    expect(totalSeconds).toBeLessThan(
      (pins.jobs[job]?.testsMinutes ?? 0) * 60 * shards,
    );
  });
});
