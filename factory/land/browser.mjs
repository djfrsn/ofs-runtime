// The browser suite on a task's branch, beside its review (docs/delivery.md, "The browser suite
// beside the review"). Two parts, both only for a change of what the page is built from:
//
// - `node factory/land/browser.mjs start` is the command of the stage `early_started`. It asks the
//   forge to run the workflow `browser` on the task's branch, unless the forge lists a run of this
//   commit already, and writes { "checks": "started", "browser", "reason" } to the outputs file.
//   `browser` is `started`, `none` (the change touches nothing the page is built from; the forge
//   is not asked anything) or `failed`, with the `reason`. It always exits with 0: a browser run
//   that could not be started is no reason to stop a task.
// - `browserOf` reads the run of the reviewed commit for `early.mjs`, which decides where the task
//   goes. It asks for nothing but one rerun of the failed jobs.
//
// A run is found by its commit, so nothing is kept between the two. A stop right after the request
// can start a second run before the forge lists the first one: the workflow then ends the older run
// of the branch, and the newest run is the one that is read.
//
// Environment of `start`: OFS_TASK_BASE, OFS_TASK_BRANCH and OFS_OUTPUTS_FILE, which the runtime
// sets.
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { HOST, REPOSITORY } from "../poll/main.mjs";
import {
  ending,
  failedIn,
  isCut,
  logOf,
  onceMore,
  ranAgain,
  refusal,
  waitFor,
} from "./jobs.mjs";
import { answer, gh, isFailed, plain, runsPath } from "./queue.mjs";

/** What the page is built from, and its tests in a browser. */
export const PAGE_PATHS = ["app", "src/ui", "test/browser"];
const WORKFLOW = "browser.yml";
/** A job of the workflow that runs a part of the suite, with the number of the part. */
const SHARD = /^browser-tests \((\d+)\)$/;
/** The report each of them uploads. */
const REPORT = "vitest-report.json";
/** Most failed tests that are handed on, and most lines and characters of the error of each. */
const TESTS = 10;
const ERROR_LINES = 15;
const ERROR_CHARS = 1500;
/** Most characters of a list of tests in a reason. */
const LIST_CHARS = 500;
/** Most red runs of main's commit that are compared with. */
const MAIN_RUNS = 2;
/** How far back in the branch's history a run of main is looked for, in commits. */
const LOOK_BACK = 1000;
/** How long after the review a run that was asked for before it may be missing from the list. */
const LISTED_WITHIN_MS = 120_000;

/** Where the forge lists the browser runs of main, newest first. */
export const mainRunsPath = `repos/${REPOSITORY}/actions/workflows/${WORKFLOW}/runs?branch=main&per_page=100`;

/** The words of `gh` that start the workflow on a branch. */
export const startCall = (branch) => [
  "workflow",
  "run",
  WORKFLOW,
  "--ref",
  branch,
  "--repo",
  `${HOST}/${REPOSITORY}`,
];

/** The words of `gh` that fetch the report of one part of a run; the folder follows them. */
export const reportCall = (run, shard) => [
  "run",
  "download",
  String(run),
  "--name",
  `vitest-report-browser-${shard}`,
  "--repo",
  `${HOST}/${REPOSITORY}`,
  "--dir",
];

/** What git printed, or an error that says what could not be done. */
function git(what, args) {
  const run = spawnSync("git", args, {
    encoding: "utf8",
    timeout: 60_000,
    maxBuffer: 16 * 1024 * 1024,
  });
  if (run.status !== 0) throw new Error(`git could not ${what}: ${plain(run.stderr, 200)}`);
  return run.stdout;
}

/** Whether the change since `base` touches what the page is built from. */
export function changesPage(base) {
  if (!base) throw new Error("the task's log holds no base commit to compare with");
  const args = ["diff", "--name-only", base, "HEAD", "--", ...PAGE_PATHS];
  return git("list the changed files", args).trim() !== "";
}

/** The newest browser run of the commit. */
function runOf(commit) {
  const runs = answer(HOST, [runsPath(REPOSITORY, commit)], "").workflow_runs ?? [];
  return runs
    .filter((run) => String(run.path ?? "").startsWith(`.github/workflows/${WORKFLOW}`))
    .toSorted((a, b) => b.id - a.id)[0];
}

/** The start of an error, without colours. */
const startOf = (text) =>
  stripVTControlCharacters(text)
    .split("\n")
    .slice(0, ERROR_LINES)
    .join("\n")
    .slice(0, ERROR_CHARS);

/** The failed tests of a report: by file and name, and a file that failed as a whole by itself. */
function testsIn(report) {
  return report.testResults.flatMap((result) => {
    // CI names a file by its place on the runner.
    const file = result.name.slice(Math.max(0, result.name.lastIndexOf("test/browser/")));
    const failed = result.assertionResults.filter((test) => test.status === "failed");
    if (failed.length === 0 && result.status === "failed")
      return [{ key: file, name: file, error: () => startOf(result.message ?? "") }];
    return failed.map((test) => {
      const name = `${file} > ${test.fullName}`;
      return { key: name, name, error: () => startOf((test.failureMessages ?? []).join("\n")) };
    });
  });
}

/** The failed tests of one part of a run; none when there is no report that can be read. */
function reportOf(run, shard) {
  const dir = mkdtempSync(join(tmpdir(), "ofs-browser-"));
  try {
    gh(HOST, [...reportCall(run.id, shard), dir], "");
    return testsIn(JSON.parse(readFileSync(join(dir, REPORT), "utf8")));
  } catch (error) {
    // Throws on when the forge gave no answer. A refusal means that the part left no report.
    refusal(error);
    return [];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * What failed in a run: its tests, and each part of it that failed or was cut off and names no
 * test. The job that gathers the parts fails with any of them, so it counts only alone.
 */
function failuresOf(run) {
  const jobs = failedIn([run]);
  const shards = jobs.filter((job) => SHARD.test(job.name));
  const failures = (shards.length > 0 ? shards : jobs).flatMap((job) => {
    const shard = SHARD.exec(job.name)?.[1];
    const tests = shard === undefined || isCut(job) ? [] : reportOf(run, shard);
    if (tests.length > 0) return tests;
    return [{ key: job.name, name: ending(job), error: () => logOf(job).tail.join("\n") }];
  });
  if (failures.length > 0) return failures;
  const name = `the run ended as ${plain(run.conclusion, 40)} and names no failed job`;
  return [{ key: "the run", name, error: () => "" }];
}

/**
 * What the browser suite says of main where the branch stands: the keys of what fails there and
 * the commit. That is the task's base, or, when no run of it is known, the newest commit before it
 * that has one. `{ waiting }` while its run goes on; no `at` when no run is known.
 */
function onMain(base) {
  const held = new Set(
    git("read the branch's history", ["rev-list", `--max-count=${LOOK_BACK}`, base]).split("\n"),
  );
  const runs = (answer(HOST, [mainRunsPath], "").workflow_runs ?? []).filter(
    // A cancelled run says nothing.
    (run) => run.conclusion !== "cancelled" && held.has(run.head_sha),
  );
  const at = runs.some((run) => run.head_sha === base) ? base : runs[0]?.head_sha;
  const ended = runs.filter((run) => run.head_sha === at && run.status === "completed");
  if (at !== undefined && ended.length === 0)
    return { waiting: `early checks: main's browser run of ${at.slice(0, 12)} has not ended` };
  const red = ended.filter((run) => isFailed(run.conclusion)).slice(0, MAIN_RUNS);
  return { at, keys: new Set(red.flatMap(failuresOf).map((failure) => failure.key)) };
}

const listOf = (failures) => plain(failures.map((failure) => failure.name).join("; "), LIST_CHARS);

/** What a red run goes back with: the change's own failures, each with its error. */
function redOf(short, { own, theirs, main, refused }) {
  const also = [];
  if (theirs.length > 0)
    also.push(`main fails these too, at ${main.at.slice(0, 12)}: ${listOf(theirs)}`);
  if (main.at === undefined)
    also.push("no browser run of main is known where the branch stands, so nothing was compared");
  if (refused !== undefined) also.push(`not run again: ${refused}`);
  if (own.length > TESTS) also.push(`${own.length - TESTS} more are in the run`);
  return {
    state: "red",
    reason: [`browser tests failed on ${short}: ${listOf(own)}`, ...also].join("; "),
    tests: own.slice(0, TESTS).map(({ name, error }) => ({ test: name, error: error() })),
  };
}

/**
 * One look at the browser run of the reviewed commit: `{ waiting }`, or `{ state, reason }` with
 * the address of the run and what ran again. `state` is `green`, `red` (with the `tests` that
 * failed), `main` (what failed is red on main where the branch stands, too) or `missing`, with
 * `ran: false` when no run was ever started. `again` is whether the failed jobs of a red run may run again.
 */
export function browserOf(at, commit, base, again) {
  const short = commit.slice(0, 12);
  const run = runOf(commit);
  if (run === undefined) {
    if (Date.now() < at.started + LISTED_WITHIN_MS)
      return { waiting: `early checks: the forge lists no browser run of ${short} yet` };
    return { state: "missing", ran: false, reason: `the forge has no browser run of ${short}` };
  }
  const goesOn = { waiting: `early checks: the browser run of ${short} has not ended` };
  const rerun = ranAgain([run]);
  if (run.status !== "completed") return rerun === undefined ? goesOn : waitFor(short, rerun);
  const seen = { run: run.html_url };
  if (rerun !== undefined) seen.rerun = rerun.map(ending);
  if (run.conclusion === "success")
    return { state: "green", reason: `the browser tests passed on ${short}`, ...seen };
  const failures = failuresOf(run);
  const main = onMain(base);
  if (main.waiting !== undefined) return main;
  const own = failures.filter((failure) => !main.keys.has(failure.key));
  const theirs = failures.filter((failure) => main.keys.has(failure.key));
  if (own.length === 0) {
    const where = `main fails these browser tests too, at ${main.at.slice(0, 12)}, where the branch stands`;
    return {
      state: "main",
      reason: `${where}, so they are not this change's: ${listOf(theirs)}`,
      ...seen,
    };
  }
  const now = { runs: [run.id], failed: [{ run: run.id }] };
  const { refused, ...wait } = again ? onceMore(at, commit, now) : {};
  if (wait.waiting !== undefined) return wait.rerun === undefined ? goesOn : wait;
  return { ...redOf(short, { own, theirs, main, refused }), ...seen };
}

/** The outputs of `early_started`. */
function start(env) {
  const checks = "started";
  try {
    if (!changesPage(env.OFS_TASK_BASE))
      return {
        checks,
        browser: "none",
        reason: `the change touches nothing under ${PAGE_PATHS.join(", ")}`,
      };
    const commit = git("name the commit", ["rev-parse", "--verify", "HEAD"]).trim();
    const reason = `the browser suite runs on ${commit.slice(0, 12)} beside the review`;
    if (runOf(commit) === undefined) {
      if (!env.OFS_TASK_BRANCH) throw new Error("OFS_TASK_BRANCH is not set");
      gh(HOST, startCall(env.OFS_TASK_BRANCH), "");
    }
    return { checks, browser: "started", reason };
  } catch (error) {
    return { checks, browser: "failed", reason: plain(error.message, 300) };
  }
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  if (process.argv[2] === "start" && process.env.OFS_OUTPUTS_FILE) {
    const outcome = start(process.env);
    writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
    process.stdout.write(`browser: ${outcome.browser}: ${outcome.reason}\n`);
  } else {
    process.stderr.write(
      "browser: run `node factory/land/browser.mjs start` as the command of a command stage\n",
    );
    process.exitCode = 1;
  }
}
