/**
 * The ceilings and the time steps of .github/workflows/ci.yml (the gate) and browser.yml (the
 * browser suite) are what quality/pins/time.json says. The workflows cannot be read by the script
 * that checks the budget, so this test holds them together: a ceiling raised in a workflow alone
 * fails here, and so does a job without one,
 * a test step that writes no report, and a suite whose time is no longer checked. Every suite is
 * spread over runners, and a second job holds the reports of all of them against the pins, once.
 * The two required checks, `test` and `test-windows`, only gather: each fails unless every job it
 * needs succeeded. What `npm run check` chains is what the Linux jobs run, part by part, and what
 * the page's own check chains is what the page's jobs run on each system. A run on main warns of
 * the jobs that came close to their ceiling, and nothing of that can fail it.
 */
import { readdirSync, readFileSync } from "node:fs";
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
/** The job that holds each suite's shards against the pins as one. */
const REPORTS = {
  "gate-linux": "linux-report",
  "gate-windows": "windows-report",
  browser: "test-browser",
} satisfies Record<Suite, string>;
/** The required checks, which run nothing themselves. */
const GATES = ["test", "test-windows"] as const;
/** The job that warns of the jobs close to their ceiling, once the required checks have ended. */
const TIMES = "job-times";
const ON_MAIN = "always() && github.ref == 'refs/heads/main'";
/** A script of the page's package, as CI runs it. */
const PAGE = "npm --prefix app run ";
/** An expression of the workflow, as it writes them. */
const expression = (text: string) => ["$", `{{ ${text} }}`].join("");
/** A shard's number and how many there are, as the workflow writes them. */
const SHARD = ["$", "{{ matrix.shard }}"].join("");
const SHARDS = ["$", "{{ strategy.job-total }}"].join("");
/** The job that says whether the base holds a pull request's commit: then no other one runs. */
const LANDED = "landed";
const NOT_LANDED = `needs.${LANDED}.outputs.landed != 'true'`;
/** What a job of the gate that needs only that one has as its condition: it may have failed. */
const FIRST = expression(`!cancelled() && ${NOT_LANDED}`);
/** The condition of one that runs whatever became of the ones it needs. */
const ALWAYS = `always() && ${NOT_LANDED}`;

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
  "continue-on-error": z.boolean().optional(),
  env: z.record(z.string(), z.string()).optional(),
  with: z.record(z.string(), z.unknown()).optional(),
});

const Workflow = z.object({
  on: z.record(z.string(), z.unknown()),
  jobs: z.record(
    z.string(),
    z.object({
      "timeout-minutes": z.number().optional(),
      "continue-on-error": z.boolean().optional(),
      if: z.string().optional(),
      // One job or several: read as a list either way.
      needs: z
        .union([z.string().transform((job) => [job]), z.array(z.string())])
        .optional(),
      strategy: z
        .object({ matrix: z.object({ shard: z.array(z.number()) }) })
        .optional(),
      steps: z.array(Step),
    }),
  ),
});

const pins = parsePins(read("quality/pins/time.json"));
const ci = Workflow.parse(parse(read(".github/workflows/ci.yml")));
const browser = Workflow.parse(parse(read(".github/workflows/browser.yml")));
/** The jobs of both; no name is in the two, which a test below holds. */
const workflow = { jobs: { ...ci.jobs, ...browser.jobs } };
const suites = Object.keys(SUITES).filter((name): name is Suite =>
  Object.hasOwn(SUITES, name),
);

function stepsOf(job: string): z.infer<typeof Step>[] {
  return workflow.jobs[job]?.steps ?? [];
}

/** The jobs it needs, but for the one that says whether there is anything to test. */
function needsOf(job: string): string[] {
  return (workflow.jobs[job]?.needs ?? []).filter((need) => need !== LANDED);
}

/** The name the workflow gives a needed job's result in a step's environment. */
function resultName(job: string): string {
  return `${job.toUpperCase().replaceAll("-", "_")}_RESULT`;
}

/** Whether the step runs tests that write the JSON report the time step reads. */
function writesReport(step: z.infer<typeof Step>): boolean {
  const run = step.run ?? "";
  if (step.env?.["OFS_TEST_REPORT"] === REPORT) return run === "npm run check";
  return (
    (run.startsWith("npx vitest run ") ||
      run.startsWith(`${PAGE}test:coverage -- `)) &&
    run.includes(" --reporter=json ") &&
    run.includes(` --outputFile.json=${REPORT}`)
  );
}

describe("the two workflows", () => {
  it("the gate runs on every change and on main, the browser suite apart from it on main", () => {
    const main = { branches: ["main"] };
    expect(ci.on).toEqual({
      push: main,
      pull_request: null,
      merge_group: null,
    });
    expect(browser.on).toEqual({
      push: main,
      schedule: [{ cron: "17 */2 * * *" }],
      workflow_dispatch: null,
    });
    // A failed required check runs again only when its whole run has ended: nothing else is in it.
    const suite = [pins.suites.browser.job, REPORTS.browser];
    expect(Object.keys(browser.jobs)).toEqual(suite);
    expect(Object.keys(ci.jobs).toSorted()).toEqual(
      [LANDED, ...GATES, ...GATES.flatMap(needsOf), TIMES].toSorted(),
    );
  });
});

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

describe("the jobs close to their ceiling", () => {
  const command = "node quality/time.ts jobs";

  it("are looked for on main when every other job of the gate has ended, by a job no check needs and that fails nothing, nor does a step of it", () => {
    expect(needsOf(TIMES)).toEqual([...GATES]);
    expect(workflow.jobs[TIMES]?.if).toBe(ON_MAIN);
    expect(workflow.jobs[TIMES]?.["continue-on-error"]).toBe(true);
    expect(GATES.flatMap(needsOf)).not.toContain(TIMES);
    const steps = stepsOf(TIMES);
    expect(steps.at(-1)?.run).toBe(command);
    for (const step of steps) expect(step["continue-on-error"]).toBe(true);
  });

  it("are looked for on main where the browser suite's runners are gathered", () => {
    const step = stepsOf(REPORTS.browser).find(({ run }) => run === command);
    expect(step).toMatchObject({ if: ON_MAIN, "continue-on-error": true });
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

  it.each(suites)(
    "of %s is in the job that gathers its runners: every shard keeps its report, and the reports are checked as one",
    (suite) => {
      const job = REPORTS[suite];
      const tests = pins.suites[suite].job;
      const shards = workflow.jobs[tests]?.strategy?.matrix.shard ?? [];
      expect(shards.length).toBeGreaterThan(1);
      // Each runner takes its share of the files, writes a report and keeps it, passed or not.
      const run = stepsOf(tests).find(writesReport)?.run ?? "";
      expect(run).toContain(` --shard=${SHARD}/${SHARDS} `);
      expect(
        stepsOf(tests).filter((step) => (step.run ?? "").includes("time.ts")),
      ).toEqual([]);
      const kept = stepsOf(tests).find(
        (step) => step.with?.["path"] === REPORT,
      );
      expect(kept?.if).toBe("always()");
      expect(kept?.with?.["name"]).toBe(`vitest-report-${suite}-${SHARD}`);
      // The job that gathers them runs whatever became of the shards, and its three steps are in
      // this order: fetch every shard's report, make one of them, hold that one against the pins.
      expect(needsOf(job)).toEqual([tests]);
      expect(workflow.jobs[job]?.if).toBe(
        suite === "browser" ? "always()" : ALWAYS,
      );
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
      expect(
        steps.filter((text) => text.includes("time.ts check")),
      ).toHaveLength(1);
      // Time asks for no fix by itself: no run opens an issue about it.
      expect(steps.filter((text) => text.includes("time.ts ask"))).toEqual([]);
    },
  );

  it("the browser suite's job fails when a shard did, after the time was checked", () => {
    const steps = stepsOf(REPORTS.browser);
    const runs = steps.map((step) => step.run ?? "");
    const required = runs.indexOf('test "$BROWSER_RESULT" = success');
    expect(required).toBeGreaterThan(
      runs.indexOf(`node quality/time.ts check browser ${REPORT}`),
    );
    expect(steps[required]?.if).toBe("always()");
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

describe("the required checks", () => {
  it.each(GATES)(
    "%s runs nothing itself and fails unless every job it needs succeeded",
    (gate) => {
      const job = workflow.jobs[gate];
      const needs = needsOf(gate);
      expect(needs.length).toBeGreaterThan(1);
      // It runs whatever became of the jobs it needs: a failed need would otherwise skip it, and
      // a required check that was skipped counts as passed. It is skipped only for a
      // commit that the base holds already.
      expect(job?.if).toBe(ALWAYS);
      expect(job?.steps).toHaveLength(1);
      const [step] = job?.steps ?? [];
      expect(step?.if).toBeUndefined();
      // Success only: a job that failed, was cancelled, ended at its ceiling or was skipped is
      // none of it.
      expect(step?.env).toEqual(
        Object.fromEntries(
          needs.map((need) => [
            resultName(need),
            expression(`needs.${need}.result`),
          ]),
        ),
      );
      expect(step?.run).toBe(
        needs
          .map((need) => `test "$${resultName(need)}" = success`)
          .join(" && "),
      );
    },
  );

  it("gather the other checks, a suite's tests and the job that holds them against the pins", () => {
    expect(needsOf("test")).toEqual([
      "linux-checks",
      "linux-app-tests",
      "linux-app",
      pins.suites["gate-linux"].job,
      REPORTS["gate-linux"],
    ]);
    expect(needsOf("test-windows")).toEqual([
      "windows-checks",
      "windows-app-tests",
      "windows-app",
      pins.suites["gate-windows"].job,
      REPORTS["gate-windows"],
    ]);
  });

  it("need only jobs that run on every event of their workflow, but for a commit that the base holds", () => {
    for (const need of GATES.flatMap(needsOf))
      expect(workflow.jobs[need]?.if, need).toBe(
        needsOf(need).length === 0 ? FIRST : ALWAYS,
      );
  });

  it("are in the one workflow that a pull request starts, whose every other job needs the one that asks the forge", () => {
    const started = readdirSync(
      fileURLToPath(new URL("../../.github/workflows", import.meta.url)),
    ).filter((name) =>
      /^ {2}pull_request/m.test(read(`.github/workflows/${name}`)),
    );
    expect(started).toEqual(["ci.yml"]);
    const { [LANDED]: asks, ...others } = ci.jobs;
    // Skipped on a push and in the queue, where it says nothing and the others run.
    expect(asks?.if).toBe("github.event_name == 'pull_request'");
    for (const [name, job] of Object.entries(others))
      expect(job.needs, name).toContain(LANDED);
  });
});

describe("the parts of npm run check", () => {
  const Package = z.object({ scripts: z.record(z.string(), z.string()) });
  const scriptsOf = (path: string) =>
    Package.parse(JSON.parse(read(path))).scripts;
  const scripts = scriptsOf("package.json");
  const parts = (scripts["check"] ?? "").split(" && ");
  /** The parts that jobs of their own run: the root tests, and the page's check (below). */
  const apart = ["npm run test:coverage", "npm run check:app"];

  it("each run on Linux: the root tests on the shards, their floor where the shards are one, the page's check in its own jobs, and every other part as a step of linux-checks", () => {
    for (const part of apart) expect(parts).toContain(part);
    expect(scripts["test:coverage"]).toBe("vitest run --coverage");
    const runs = stepsOf("linux-checks").map((step) => step.run ?? "");
    expect(runs.filter((run) => run.startsWith("npm run "))).toEqual(
      parts.filter((part) => !apart.includes(part)),
    );
    // A runner alone covers part of the source and is held to no floor; the report job merges
    // the shards' coverage with the floor of vitest.config.ts in force.
    const tests = stepsOf(pins.suites["gate-linux"].job).find(writesReport);
    expect(tests?.run).toMatch(/^npx vitest run --coverage /);
    expect(tests?.run).toContain(" --reporter=blob ");
    const floor = stepsOf(REPORTS["gate-linux"]).map((step) => step.run);
    expect(floor).toContain(
      "npx vitest run --merge-reports --coverage --reporter=default",
    );
  });

  it.each(["linux", "windows"])(
    "of the page each run once on %s: its tests on two runners, their floor where the two are one, and every other part as a step there",
    (system) => {
      const page = scriptsOf("app/package.json");
      const chained = (page["check"] ?? "").split(" && ");
      expect(scripts["check:app"]).toBe("npm --prefix app run check");
      expect(chained).toContain("npm run test:coverage");
      expect(page["test:coverage"]).toBe("vitest run --coverage");
      const tests = `${system}-app-tests`;
      const whole = `${system}-app`;
      const ofPage = (job: string) =>
        stepsOf(job).filter((step) => step.run?.startsWith(PAGE));

      // Each runner takes its share, names what fails in the log and keeps its coverage, passed
      // or not. It covers part of the page and is held to no floor.
      expect(workflow.jobs[tests]?.strategy?.matrix.shard).toEqual([1, 2]);
      expect(ofPage(tests)).toHaveLength(1);
      const run = ofPage(tests)[0]?.run;
      expect(run).toContain(`${PAGE}test:coverage -- `);
      for (const flag of [
        `--shard=${SHARD}/${SHARDS}`,
        "--reporter=default",
        "--reporter=blob",
      ])
        expect(run).toContain(` ${flag} `);
      const kept = stepsOf(tests).find(
        (step) => step.with?.["path"] === "app/.vitest/blob",
      );
      expect(kept?.if).toBe("always()");
      expect(kept?.with?.["name"]).toBe(`vitest-blob-app-${system}-${SHARD}`);

      // The other parts, then the coverage of both runners with the page's floor in force.
      expect(needsOf(whole)).toEqual([tests]);
      expect(ofPage(whole).map((step) => step.run)).toEqual([
        ...chained
          .filter((part) => part !== "npm run test:coverage")
          .map((part) => part.replace(/^npm run /, PAGE)),
        `${PAGE}test:coverage -- --merge-reports --reporter=default`,
      ]);
      for (const step of ofPage(whole)) expect(step.if).toBe("always()");
      // What fetches the coverage is the step before the last.
      const fetch = stepsOf(whole).at(-2);
      expect(fetch?.if).toBe("always()");
      expect(fetch?.run).toContain(
        ` --pattern 'vitest-blob-app-${system}-*' --dir shard-blobs`,
      );
    },
  );
});
