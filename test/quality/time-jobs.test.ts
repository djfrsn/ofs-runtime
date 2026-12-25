/**
 * The jobs of a run that came close to their ceiling (`quality/time-jobs.ts`), and the command that
 * warns of them (`node quality/time.ts jobs`) as CI runs it, with a fake `gh`: it names the job, its
 * time and its ceiling, and ends with success whatever the forge answers.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parsePins } from "../../quality/time-budget.ts";
import { closeToCeiling, type Job } from "../../quality/time-jobs.ts";
import { fakeGh, type GhReply } from "../helpers/fake-gh.js";
import { useTemp } from "../runtime/helpers.js";

const temp = useTemp();
const REPOSITORY = fileURLToPath(new URL("../..", import.meta.url));
const START = Date.UTC(2026, 0, 1);
const TITLE = "Jobs close to their ceiling";

/** A job that ran so many seconds; without them it has not ended. */
function ran(name: string, seconds?: number, conclusion = "success"): Job {
  const ended = seconds !== undefined;
  return {
    name,
    conclusion: ended ? conclusion : null,
    started_at: new Date(START).toISOString(),
    completed_at: ended ? new Date(START + seconds * 1000).toISOString() : null,
  };
}

describe("a job close to its ceiling", () => {
  const CEILINGS = { page: { minutes: 5 }, tests: { minutes: 10 } };
  const close = (...jobs: Job[]) => closeToCeiling(jobs, CEILINGS);

  it("is one that used more than 80% of it, and not one at 80%", () => {
    expect(close(ran("page", 240), ran("tests", 480))).toEqual([]);
    expect(close(ran("page", 249))).toEqual([
      "page: 249 s of its ceiling of 300 s (83%)",
    ]);
  });

  it("is named with its shard, the closest first, also when it was ended there", () => {
    expect(close(ran("tests (2)", 500), ran("page", 301, "cancelled"))).toEqual(
      [
        "page: 301 s of its ceiling of 300 s (100%)",
        "tests (2): 500 s of its ceiling of 600 s (83%)",
      ],
    );
  });

  it("is none that was skipped, has not ended or has no ceiling", () => {
    expect(
      close(ran("page", 290, "skipped"), ran("tests"), ran("other", 9999)),
    ).toEqual([]);
  });
});

/** Runs the command as the workflow does. */
function command(reply: Omit<GhReply, "match">) {
  const dir = temp("time-jobs");
  const summary = join(dir, "summary.md");
  writeFileSync(summary, "");
  const gh = fakeGh(dir, [{ match: ["api", "--paginate"], ...reply }]);
  const { status, stdout, stderr } = spawnSync(
    process.execPath,
    ["quality/time.ts", "jobs"],
    {
      cwd: REPOSITORY,
      encoding: "utf8",
      env: {
        ...process.env,
        ...gh.env,
        GITHUB_RUN_ID: "10",
        GITHUB_STEP_SUMMARY: summary,
      },
    },
  );
  expect(status, stderr).toBe(0);
  const asked = gh.calls().map(({ args }) => args[2]);
  expect(asked).toEqual([
    "repos/{owner}/{repo}/actions/runs/10/jobs?per_page=100",
  ]);
  return { log: stdout, summary: readFileSync(summary, "utf8") };
}

const listed = (...jobs: Job[]) => ({
  stdout: jobs.map((job) => `${JSON.stringify(job)}\n`).join(""),
});

describe("the command on a run of CI", () => {
  const { jobs } = parsePins(
    readFileSync(join(REPOSITORY, "quality", "pins", "time.json"), "utf8"),
  );
  const ceiling = (jobs["linux-app-tests"]?.minutes ?? 0) * 60;

  it("warns of the job with its time and its ceiling, writes it to the summary, and ends with success", () => {
    const { log, summary } = command(
      listed(ran("linux-app-tests (1)", ceiling), ran("linux-app", 1)),
    );
    const line = `linux-app-tests (1): ${ceiling} s of its ceiling of ${ceiling} s (100%)`;
    expect(log).toBe(`::warning title=${TITLE}::${line}\n`);
    expect(summary).toBe(`## ${TITLE}\n\n- ${line}\n\n`);
  });

  it("says that there is none", () => {
    const { log, summary } = command(listed(ran("linux-app", 1)));
    const none = "No job that has ended used more than 80% of its ceiling.";
    expect(log).toBe(`${none}\n`);
    expect(summary).toContain(none);
  });

  it("names what went wrong when the forge does not answer, and ends with success", () => {
    const { log, summary } = command({ stderr: "HTTP 503\n", exitCode: 1 });
    expect(log).toContain(`::warning title=${TITLE}::stopped: `);
    expect(summary).toContain("- stopped: ");
  });
});
