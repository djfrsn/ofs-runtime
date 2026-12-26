// What the forge's runs of the workflow `ci` say: which commits of main were tested, and what failed
// in a run, by system and test (docs/delivery.md, "After the merge"). The watch (`../poll/main.mjs`),
// the mending (`mend.mjs`) and the scripts that print the
// tested commit and the trial's numbers all read it here, so a failure has one name everywhere.
//
// One run tests one commit on Linux, on Windows and, on main, in the browser. On main the forge keeps
// one run going and the newest commit waiting: a run it dropped for a newer one was cancelled before
// it began, and its commit counts as not tested.
//
// What failed in one attempt of a run never changes, and its reports are overwritten when its jobs
// run again. So it is kept in a small file under OFS_HOME.
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import {
  answer,
  BROKEN,
  gh,
  isFailed,
  jobsPath,
  LIMITED,
  logCall,
  plain,
  rerunCall,
} from "./queue.mjs";

export const HOST = "github.com";
export const REPOSITORY = "gigabrain-os/ofs-runtime";
/** The workflow that tests a commit, and the one that looks for the commit that broke it. */
export const WORKFLOW = "ci.yml";
export const SUSPECTS = "suspects.yml";
const REPORT = "vitest-report.json";

/** Each job that runs tests: its system, the suite of `suspects.yml`, and how its reports are called. */
const TESTS = {
  "linux-tests": { system: "Linux", suite: "root", report: "gate-linux" },
  "linux-app-tests": { system: "Linux", suite: "page", report: "app-linux" },
  "windows-tests": { system: "Windows", suite: "root", report: "gate-windows" },
  "windows-app-tests": { system: "Windows", suite: "page", report: "app-windows" },
  "browser-tests": { system: "browser", suite: "browser", report: "browser" },
};
/** The jobs that only gather others: one that failed says nothing its parts do not. */
const GATHERS = new Set(["test", "test-windows"]);
/** Steps that fail because a test job of their system did. */
const FOLLOWS = /^(?:Fetch |The reports as one|Coverage |Require every )/;
/** Steps that fail when main does not build or start (.github/workflows/ci.yml). */
const BUILDS = /^(?:Run \.\/\.github\/actions\/setup|Build|Start)$/;

/** Most lines and characters of a failure's error: it goes into a prompt. */
const ERROR_LINES = 15;
const ERROR_CHARS = 1500;
const DAYS_KEPT = 30;
const DAY_MS = 24 * 3600_000;
/** A call that ended without the forge's answer: unlike a refusal, it is asked again. */
const NO_ANSWER = /could not be run to its end|connecting|connection|time(?:d )?out|\bEOF\b/i;
/** What `gh` writes before each line of a log: the job, the step and the time. */
const LINE_PREFIX = /^[^\t]*\t[^\t]*\t﻿?(?:\d{4}-\d\d-\d\dT[\d:.]+Z ?)?/;

const workflowRuns = (workflow, query) =>
  `repos/${REPOSITORY}/actions/workflows/${workflow}/runs?${query}`;
/** Where the forge lists the runs that a push to main started, newest first. */
export const mainRunsPath = workflowRuns(WORKFLOW, "branch=main&event=push&per_page=100");
/** Where it lists the runs somebody asked for on one commit, and those of `suspects.yml`. */
export const suspectRunsPath = workflowRuns(SUSPECTS, "event=workflow_dispatch&per_page=100");
export const runPath = (id) => `repos/${REPOSITORY}/actions/runs/${id}`;

/** The words of `gh` that start a workflow on a branch, with its inputs. */
export const startCall = (workflow, branch, inputs = {}) => [
  "workflow",
  "run",
  workflow,
  "--ref",
  branch,
  "--repo",
  `${HOST}/${REPOSITORY}`,
  ...Object.entries(inputs).flatMap(([name, value]) => ["-f", `${name}=${value}`]),
];

/** The words of `gh` that fetch the report of one part of a run; the folder follows them. */
export const reportCall = (run, name) => [
  "run",
  "download",
  String(run),
  "--name",
  `vitest-report-${name}`,
  "--repo",
  `${HOST}/${REPOSITORY}`,
  "--dir",
];

const newestFirst = (runs) => (runs ?? []).toSorted((a, b) => b.id - a.id);

/** The runs behind one of the paths above, newest first. */
export const runsAt = (path) => newestFirst(answer(HOST, [path], "").workflow_runs);

/** Whether the run came to an end that says something of its commit. */
export const tested = (run) =>
  run.status === "completed" &&
  (run.conclusion === "success" || (isFailed(run.conclusion) && run.conclusion !== "cancelled"));

export const passed = (run) => tested(run) && run.conclusion === "success";

/** The jobs of the newest attempt of a run. */
export const jobsOf = (run) =>
  answer(HOST, [jobsPath(REPOSITORY, run.id, run.run_attempt)], "").jobs ?? [];

const noAnswer = (error) =>
  [LIMITED, BROKEN, NO_ANSWER].some((words) => words.test(error.message));

/** Whether the forge did not answer, so that asking again later can cure it. */
export const unanswered = (error) =>
  !error.fatal && (noAnswer(error) || error.message.startsWith("gh "));

/** Why the forge refused a call. A call it did not answer is thrown on: it is asked again. */
export function refusal(error) {
  if (error.fatal || noAnswer(error)) throw error;
  return plain(error.message, 300);
}

/** Has the forge run the failed jobs of a run again: nothing, or why it did not take that. */
export function rerun(run) {
  try {
    gh(HOST, rerunCall(HOST, REPOSITORY, run.id), "");
    return undefined;
  } catch (error) {
    return refusal(error);
  }
}

/**
 * What a commit of main says of the change it is: `{ sha, title }`, with `pull`, the number its title
 * ends with, and `task` and `ticket` where its message has a line for them.
 */
export function changeOf(sha, message) {
  const [title] = message.split("\n");
  const pull = /\(#(\d+)\)\s*$/.exec(title)?.[1];
  const task = /^(?:ofs-)?task[ \t]*:[ \t]*(t-[a-z0-9]{4,16})\s*$/im.exec(message)?.[1];
  const ticket = /^ticket[ \t]*:[ \t]*(\S{1,64})\s*$/im.exec(message)?.[1];
  return {
    sha,
    title: plain(title, 200),
    ...(pull && { pull: Number(pull) }),
    ...(task && { task }),
    ...(ticket && { ticket: plain(ticket, 64) }),
  };
}

// ---- What failed ----

/** A job's name without its shard, and the shard. */
function partsOf(name) {
  const [, base = name, shard] = /^(.*?) \((.+)\)$/.exec(name) ?? [];
  return { base, shard };
}

function systemOf(base) {
  if (base === "test-browser") return "browser";
  if (/^windows-|^test-windows$/.test(base)) return "Windows";
  return TESTS[base]?.system ?? "Linux";
}

/** The start of an error, without colours. */
const startOf = (text) =>
  stripVTControlCharacters(text)
    .split("\n")
    .slice(0, ERROR_LINES)
    .join("\n")
    .slice(0, ERROR_CHARS);

/** The end of a failed job's output, without what `gh` writes before a line. */
function logOf(job) {
  try {
    const lines = stripVTControlCharacters(gh(HOST, logCall(HOST, REPOSITORY, job.id), ""))
      .split("\n")
      .map((line) => line.replace(LINE_PREFIX, "").trimEnd())
      .filter(Boolean);
    return lines.slice(-ERROR_LINES).join("\n").slice(-ERROR_CHARS);
  } catch (error) {
    return `its output could not be read: ${refusal(error)}`;
  }
}

/** The path of a test file from the repository's root: a report names it by its place on the runner. */
export const fileOf = (path) =>
  /^(?:.*?\/)?((?:app\/src|test)\/.*)$/.exec(path.replaceAll("\\", "/"))?.[1] ?? path;

/** The failed tests of a report; a file that failed as a whole counts by itself. */
function testsIn(report, { system, suite }) {
  return report.testResults.flatMap((result) => {
    const file = fileOf(result.name);
    const of = (name, error) => ({ key: `${system}: ${name}`, system, suite, file, name, error });
    const failed = result.assertionResults.filter((test) => test.status === "failed");
    if (failed.length === 0)
      return result.status === "failed" ? [of(file, startOf(result.message ?? ""))] : [];
    return failed.map((test) =>
      of(`${file} > ${test.fullName}`, startOf((test.failureMessages ?? []).join("\n"))),
    );
  });
}

/** The failed tests of one part of a run; none when it left no report that can be read. */
function reportOf(run, job, shard) {
  const dir = mkdtempSync(join(tmpdir(), "ofs-report-"));
  try {
    gh(HOST, [...reportCall(run.id, `${job.report}-${shard}`), dir], "");
    return testsIn(JSON.parse(readFileSync(join(dir, REPORT), "utf8")), job);
  } catch (error) {
    refusal(error);
    return [];
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const isCut = (job) => job.conclusion === "cancelled" || job.conclusion === "timed_out";

/** What a failed job says by itself: that it was cut off, or each step that failed. */
function stepsOf(job, base, follows) {
  const system = systemOf(base);
  const of = (what, build, blind) => ({
    key: `${system}: ${base}: ${what}`,
    system,
    name: `${base}: ${what}`,
    build,
    blind: blind || build || TESTS[base] !== undefined,
    error: logOf(job),
  });
  if (isCut(job)) return [of("cut off by the forge", false, true)];
  const steps = (job.steps ?? []).filter((step) => isFailed(step.conclusion));
  if (steps.length === 0) return [of("failed", false, true)];
  return steps
    .filter((step) => !(follows && FOLLOWS.test(step.name)))
    .map((step) => of(step.name, BUILDS.test(step.name), false));
}

function readFailures(run) {
  const failed = jobsOf(run)
    .filter((job) => isFailed(job.conclusion))
    .map((job) => ({ job, ...partsOf(job.name) }));
  const inTests = new Set(failed.filter(({ base }) => TESTS[base]).map(({ base }) => systemOf(base)));
  const found = failed.flatMap(({ job, base, shard }) => {
    if (GATHERS.has(base)) return [];
    const tests = TESTS[base];
    const named = tests === undefined || isCut(job) ? [] : reportOf(run, tests, shard);
    return named.length > 0 ? named : stepsOf(job, base, inTests.has(systemOf(base)));
  });
  const once = [...new Map(found.map((failure) => [failure.key, failure])).values()];
  // What stops the build stops everything else, so it is named first.
  if (once.length > 0) return once.toSorted((a, b) => Number(b.build ?? 0) - Number(a.build ?? 0));
  const name = `the run ended as ${plain(run.conclusion, 40)} and names no failed job`;
  return [{ key: "the run", system: "Linux", name, blind: true, error: "" }];
}

const keptFolder = () =>
  process.env.OFS_HOME ? join(process.env.OFS_HOME, "ci-failures") : undefined;

function keep(folder, file, failures) {
  mkdirSync(folder, { recursive: true });
  for (const name of readdirSync(folder)) {
    const old = join(folder, name);
    if (Date.now() - (statSync(old, { throwIfNoEntry: false })?.mtimeMs ?? 0) > DAYS_KEPT * DAY_MS)
      rmSync(old, { force: true });
  }
  writeFileSync(`${file}.${process.pid}`, JSON.stringify(failures));
  renameSync(`${file}.${process.pid}`, file);
}

/**
 * What failed in the newest attempt of an ended run: `{ key, system, name, error }`, with `suite` and
 * `file` for a test, and `build` when it says that main does not build or start. `blind` says that it
 * kept tests of its system from being run or read. The same failure in two runs has the same `key`.
 */
export function failuresOf(run) {
  const folder = keptFolder();
  const file = folder && join(folder, `${run.id}-${run.run_attempt}.json`);
  try {
    if (file) return JSON.parse(readFileSync(file, "utf8"));
  } catch {
    // Not read before.
  }
  const failures = readFailures(run);
  if (file) keep(folder, file, failures);
  return failures;
}

/** Whether `failures`, all of a run, keep it unknown how the tests of a system are in that run. */
export const hides = (failures, system) => failures.some((one) => one.blind && one.system === system);

/** Whether a run in which `failures` failed shows that another failure is not there. */
export const showsGone = (failures, { key, system }) =>
  !failures.some((one) => one.key === key) && !hides(failures, system);

/** The names of failures as one text, at most `limit` characters. */
export const namesOf = (failures, limit) =>
  plain(failures.map(({ system, name }) => `${name} (${system})`).join("; "), limit);
