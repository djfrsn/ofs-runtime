// The jobs of the forge's workflow runs, for what reads a reviewed commit's results (`early.mjs`,
// `browser.mjs`): which failed and how, the end of their output, and their one rerun
// (docs/delivery.md, "The forge's checks beside the review"). That jobs ran again is read from the
// forge and kept nowhere else: a workflow run whose `run_attempt` is above one.
import { stripVTControlCharacters } from "node:util";
import { HOST, REPOSITORY } from "../poll/main.mjs";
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
  runsPath,
} from "./queue.mjs";

/** Most failed jobs whose output is read, and most lines and characters of one: a prompt gets it. */
export const LOGS = 6;
const LOG_LINES = 60;
const LOG_CHARS = 3000;
/** Most characters of one list of jobs in a reason, so that a long one leaves room for the other. */
const LIST_CHARS = 350;
/** What is said of jobs the forge did not name. */
export const UNNAMED = "the forge did not say which";
/** A call that ended without the forge's answer: unlike a refusal, it is asked again. */
const NO_ANSWER = /could not be run to its end|connecting|connection|time(?:d )?out|\bEOF\b/i;
/** Refused because a rerun is under way: the forge's list of runs can be behind. */
const UNDER_WAY = /already running|still running|in progress/i;
/** What `gh` writes before each line of a log: the job, the step and the time. */
const LINE_PREFIX = /^[^\t]*\t[^\t]*\t﻿?(?:\d{4}-\d\d-\d\dT[\d:.]+Z ?)?/;

/** The end of a failed job's output: its failed steps, without what `gh` writes before a line. */
export function logOf(job) {
  try {
    const lines = stripVTControlCharacters(gh(HOST, logCall(HOST, REPOSITORY, job.id), ""))
      .split("\n")
      .map((line) => line.replace(LINE_PREFIX, "").trimEnd())
      .filter((line) => line !== "");
    const kept = lines.slice(-LOG_LINES).join("\n").slice(-LOG_CHARS);
    return { job: job.name, tail: kept.split("\n") };
  } catch (error) {
    return { job: job.name, tail: [plain(`its output could not be read: ${error.message}`, 300)] };
  }
}

/** Whether the forge ended the job before it was through. */
export const isCut = (job) => job.conclusion === "cancelled" || job.conclusion === "timed_out";

/** How a failed job ended, in a word or two. */
const word = (job) => (isCut(job) ? job.conclusion.replace("_", " ") : "failed");

/** A failed job with how it ended: one that was cut off has no failed test to look for. */
export function ending(job) {
  if (!isCut(job)) return `${job.name}: failed`;
  const minutes = Math.round((Date.parse(job.completed_at) - Date.parse(job.started_at)) / 60_000);
  const after = minutes >= 0 ? ` after ${minutes} min` : "";
  return `${job.name}: cut off by the forge${after} (${word(job)})`;
}

/** Each of `jobs` with how it ended, as one line of a reason. */
export const endings = (jobs) => plain(jobs.map(ending).join(", ") || UNNAMED, LIST_CHARS);

/** The workflow runs of the commit that have one of these ids, as the forge lists them. */
export const runsOf = (commit, ids) =>
  (answer(HOST, [runsPath(REPOSITORY, commit)], "").workflow_runs ?? []).filter((run) =>
    ids.includes(run.id),
  );

/** Those of `runs` that reported one of the failed checks. */
export const behind = (runs, failed) =>
  runs.filter((run) => failed.some((check) => check.run === run.id));

/** The jobs that failed in the newest attempt of each run, or in the one `back` before it. */
export const failedIn = (runs, back = 0) =>
  runs
    .flatMap(
      (run) => answer(HOST, [jobsPath(REPOSITORY, run.id, run.run_attempt - back)], "").jobs ?? [],
    )
    .filter((job) => isFailed(job.conclusion));

/** The same, and none when the forge does not say: their names decide nothing. */
export function namesIn(runs, back) {
  try {
    return failedIn(runs, back);
  } catch {
    return [];
  }
}

/** The jobs that ran again, as they ended before that; undefined when no run was run again. */
export function ranAgain(runs) {
  const again = runs.filter((run) => run.run_attempt > 1);
  return again.length > 0 ? namesIn(again, 1) : undefined;
}

/** The same of a commit that is not red. A forge that does not say counts as no rerun. */
export function rerunOf(commit, ids) {
  try {
    return ids.length > 0 ? ranAgain(runsOf(commit, ids)) : undefined;
  } catch {
    return undefined;
  }
}

/** The wait for the checks, or for the jobs that run again when there are any. */
export function waitFor(short, rerun) {
  if (rerun === undefined)
    return { waiting: `early checks: the required checks of ${short} have not ended` };
  const jobs = rerun.map((job) => `${job.name}, ${word(job)}`).join("; ") || UNNAMED;
  return { waiting: plain(`early checks: a failed job runs again: ${jobs}`, 200), rerun };
}

/** Why the forge refused a call. A call it did not answer is thrown on: it is asked again. */
export function refusal(error) {
  if (error.fatal || [LIMITED, BROKEN, NO_ANSWER].some((words) => words.test(error.message)))
    throw error;
  return plain(error.message, 300);
}

/** Asks the forge to run the failed jobs of each run again: whether it does, or why not. */
function askAgain(runs) {
  let runsAgain = false;
  let refused;
  for (const run of runs) {
    try {
      gh(HOST, rerunCall(HOST, REPOSITORY, run.id), "");
      runsAgain = true;
    } catch (error) {
      if (UNDER_WAY.test(error.message)) runsAgain = true;
      else refused = refusal(error);
    }
  }
  return { runsAgain, refused };
}

/**
 * The one rerun of a red commit: the wait for it, or `{ refused }` with why there is none, or
 * nothing when the failed jobs ran again already and this is the second result.
 */
export function onceMore(at, commit, now) {
  const short = commit.slice(0, 12);
  let runs;
  try {
    runs = runsOf(commit, now.runs);
  } catch (error) {
    return { refused: `the workflow runs could not be read: ${refusal(error)}` };
  }
  if (runs.some((run) => run.status !== "completed")) return waitFor(short, ranAgain(runs));
  if (runs.some((run) => run.run_attempt > 1)) return {};
  const red = behind(runs, now.failed);
  if (red.length === 0) return { refused: "no workflow run of the forge reported the check" };
  // A wait that began this late could pass the stage's own limit, which fails the task.
  if (Date.now() >= at.started + 2 * at.limit * 1000)
    return { refused: `more than ${2 * at.limit} seconds have passed since the review` };
  const jobs = namesIn(red);
  const { runsAgain, refused } = askAgain(red);
  return runsAgain ? waitFor(short, jobs) : { refused };
}
