// Reads what the forge's checks said of the commit a review has just judged, and says where the
// task goes: the command of the stage `early_result` (docs/delivery.md, "The forge's checks beside
// the review"). The checks were started before the review by the stage `early_checks`, which
// pushes the task's branch and opens the draft pull request. This script pushes nothing; the one
// thing it asks of the forge is to run failed jobs again. Each run looks once and exits:
//
//   0   the outputs file holds { "result", "review", "checks", "commit", "reason" }. `result` is
//       the stage to go to: `implement` or `deliver`. `review` is the review's { "verdict",
//       "findings" }, so the gate at the visit limit of `implement` still shows them; it is not
//       a `verdict` of its own, by which a reader of the log knows a review. `checks` is
//       green   the required checks passed: the review's verdict decides
//       red     they failed: `implement`, whatever the verdict, with the failed jobs in
//               `failedJobs` and the end of their output in `logs`; one the forge cut off is
//               named as that. A commit is sent back for its checks once: when the implementer
//               changed nothing after that, the verdict decides
//       unused  there is no result to use (the limit passed, none can come, or the base's newest
//               commit fails the same checks, so they say nothing of this change): the verdict
//               decides, and `reason` says why
//       `rerun` is there when failed jobs ran again: each with how it ended before that
//   75  the checks have not ended, or their failed jobs run again:
//       { "waiting": "early checks: ..." }; run again later
//   1   a setting is missing or wrong, with one sentence on standard error.
//
// When the review approved and the checks are red, the forge is asked once to run the failed jobs
// again, and the second result decides. That they ran again is read from the forge and kept
// nowhere else: a workflow run whose `run_attempt` is above one, by this script or by a person.
//
// The reviewed commit is the HEAD of the task's worktree: a review changes no file. The checks are
// read of that commit by its id, so a result of any other commit is never taken for it. A second
// run and a run after a crash read the same things again (x-ofs.run.rerun). Whether a commit was
// sent back before is read from the outputs files of this stage's earlier visits, which the
// runtime keeps beside this one.
//
// Environment: PULL_REQUEST (from the outputs of `early_checks`), REVIEW_VERDICT and
// REVIEW_FINDINGS (from those of `review`, the findings as JSON), EARLY_LIMIT_SECONDS (how long
// after the start of the visit the checks are waited for, default 1800, and twice that when failed
// jobs run again; the stage's own `retry.timeoutSeconds` has to be longer than twice this),
// LAND_BASE (the branch whose rules name the required checks, default main), and
// OFS_VISIT_STARTED_AT and OFS_OUTPUTS_FILE, which the runtime sets. The forge and the repository
// are those of `../poll/main.mjs`.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import {
  failing,
  HOST,
  readCommit,
  readLanded,
  REPOSITORY,
  requiredChecks,
  standing,
} from "../poll/main.mjs";
import {
  answer,
  ask,
  BROKEN,
  gh,
  isFailed,
  jobsPath,
  LIMITED,
  logCall,
  plain,
  READ,
  REASON_LIMIT,
  rerunCall,
  runsPath,
} from "./queue.mjs";

const RETRY = 75;
/** Most failed jobs whose output is read, and most lines and characters of one: a prompt gets it. */
const LOGS = 6;
const LOG_LINES = 60;
const LOG_CHARS = 3000;
/** Most characters of one list of jobs in a reason, so that a long one leaves room for the other. */
const LIST_CHARS = 350;
/** What is said of jobs the forge did not name. */
const UNNAMED = "the forge did not say which";
/** A call that ended without the forge's answer: unlike a refusal, it is asked again. */
const NO_ANSWER = /could not be run to its end|connecting|connection|time(?:d )?out|\bEOF\b/i;
/** Refused because a rerun is under way: the forge's list of runs can be behind. */
const UNDER_WAY = /already running|still running|in progress/i;
/** The name of an outputs file: the stage and the visit. */
const OUTPUTS_NAME = /^(.+)-(\d+)\.json$/;
/** What `gh` writes before each line of a log: the job, the step and the time. */
const LINE_PREFIX = /^[^\t]*\t[^\t]*\t﻿?(?:\d{4}-\d\d-\d\dT[\d:.]+Z ?)?/;

/** The review's findings, as the runtime gives an output that is a list: its JSON text. */
function findingsOf(text) {
  try {
    return JSON.parse(text || "[]");
  } catch {
    throw new Error(
      "REVIEW_FINDINGS is not JSON; set it to {{outputs.<the review stage>.findings}} in x-ofs.run.env",
    );
  }
}

/** The settings of this run, each checked. */
function settings(env) {
  const started = Date.parse(env.OFS_VISIT_STARTED_AT ?? "");
  if (Number.isNaN(started) || !env.OFS_OUTPUTS_FILE)
    throw new Error(
      "OFS_VISIT_STARTED_AT or OFS_OUTPUTS_FILE is not set; run this script as the command of a command stage",
    );
  const verdict = env.REVIEW_VERDICT;
  if (verdict !== "approved" && verdict !== "changes_requested")
    throw new Error(
      `REVIEW_VERDICT is ${plain(verdict, 40) || "not set"}; set it to {{outputs.<the review stage>.verdict}} in x-ofs.run.env`,
    );
  if (!env.PULL_REQUEST)
    throw new Error(
      "PULL_REQUEST is not set; set it to {{outputs.<the stage that opens the draft>.pullRequest}} in x-ofs.run.env",
    );
  const limit = Number(env.EARLY_LIMIT_SECONDS || 1800);
  if (!Number.isInteger(limit) || limit < 1)
    throw new Error(
      `EARLY_LIMIT_SECONDS is ${plain(env.EARLY_LIMIT_SECONDS, 40)}; it is a whole number above 0`,
    );
  return {
    review: { verdict, findings: findingsOf(env.REVIEW_FINDINGS) },
    started,
    limit,
    url: env.PULL_REQUEST,
    base: env.LAND_BASE || "main",
    file: env.OFS_OUTPUTS_FILE,
  };
}

/** The commit the review judged. */
function reviewed() {
  const run = spawnSync("git", ["rev-parse", "--verify", "HEAD"], {
    encoding: "utf8",
    timeout: 60_000,
  });
  if (run.status !== 0) throw new Error("git could not name the reviewed commit; run ofs retry");
  return run.stdout.trim();
}

/** Whether an earlier visit of this stage sent `commit` back for its checks. */
function sentBack(file, commit) {
  const [, stage, visit] = OUTPUTS_NAME.exec(basename(file)) ?? [];
  if (stage === undefined) return false;
  return readdirSync(dirname(file)).some((name) => {
    const [, of, number] = OUTPUTS_NAME.exec(name) ?? [];
    if (of !== stage || Number(number) >= Number(visit)) return false;
    try {
      const said = JSON.parse(readFileSync(join(dirname(file), name), "utf8"));
      return said.checks === "red" && said.commit === commit;
    } catch {
      return false;
    }
  });
}

/** The end of a failed job's output: its failed steps, without what `gh` writes before a line. */
function logOf(job) {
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
const isCut = (job) => job.conclusion === "cancelled" || job.conclusion === "timed_out";

/** How a failed job ended, in a word or two. */
const word = (job) => (isCut(job) ? job.conclusion.replace("_", " ") : "failed");

/** A failed job with how it ended: one that was cut off has no failed test to look for. */
function ending(job) {
  if (!isCut(job)) return `${job.name}: failed`;
  const minutes = Math.round((Date.parse(job.completed_at) - Date.parse(job.started_at)) / 60_000);
  const after = minutes >= 0 ? ` after ${minutes} min` : "";
  return `${job.name}: cut off by the forge${after} (${word(job)})`;
}

/** Each of `jobs` with how it ended, as one line of a reason. */
const endings = (jobs) => plain(jobs.map(ending).join(", ") || UNNAMED, LIST_CHARS);

/** The workflow runs of the commit that have one of these ids, as the forge lists them. */
const runsOf = (commit, ids) =>
  (answer(HOST, [runsPath(REPOSITORY, commit)], "").workflow_runs ?? []).filter((run) =>
    ids.includes(run.id),
  );

/** Those of `runs` that reported one of the failed checks. */
const behind = (runs, failed) => runs.filter((run) => failed.some((check) => check.run === run.id));

/** The jobs that failed in the newest attempt of each run, or in the one `back` before it. */
const failedIn = (runs, back = 0) =>
  runs
    .flatMap(
      (run) => answer(HOST, [jobsPath(REPOSITORY, run.id, run.run_attempt - back)], "").jobs ?? [],
    )
    .filter((job) => isFailed(job.conclusion));

/** The same, and none when the forge does not say: their names decide nothing. */
function namesIn(runs, back) {
  try {
    return failedIn(runs, back);
  } catch {
    return [];
  }
}

/** The jobs that ran again, as they ended before that; undefined when no run was run again. */
function ranAgain(runs) {
  const again = runs.filter((run) => run.run_attempt > 1);
  return again.length > 0 ? namesIn(again, 1) : undefined;
}

/** The same of a commit that is not red. A forge that does not say counts as no rerun. */
function rerunOf(commit, ids) {
  try {
    return ids.length > 0 ? ranAgain(runsOf(commit, ids)) : undefined;
  } catch {
    return undefined;
  }
}

/** The wait for the checks, or for the jobs that run again when there are any. */
function waitFor(short, rerun) {
  if (rerun === undefined)
    return { waiting: `early checks: the required checks of ${short} have not ended` };
  const jobs = rerun.map((job) => `${job.name}, ${word(job)}`).join("; ") || UNNAMED;
  return { waiting: plain(`early checks: a failed job runs again: ${jobs}`, 200), rerun };
}

/** Why the forge refused a call. A call it did not answer is thrown on: it is asked again. */
function refusal(error) {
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
function onceMore(at, commit, now) {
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

/** What the reason says of the failed jobs beyond the names of the checks. */
function detail(jobs, rerun, left, refused) {
  const said = [];
  if (rerun !== undefined)
    said.push(`before their rerun: ${endings(rerun)}`, `after it: ${endings(jobs)}`);
  else if (jobs.some(isCut)) said.push(endings(jobs.filter(isCut)));
  // A commit has one rerun, so a second workflow that a stop kept from it gets none later.
  if (rerun !== undefined && left.length > 0) said.push(`not run again: ${endings(left)}`);
  if (refused !== undefined) said.push(`not run again: ${refused}`);
  return said.map((text) => `; ${text}`).join("");
}

/**
 * What a red commit goes back with: the failed jobs behind the failed checks by name, the end of
 * the output of each, and in `reason` how they ended, before a rerun too when there was one.
 */
function failures(commit, { reason, now, refused }) {
  const names = now.failed.map((check) => check.name);
  try {
    const runs = runsOf(commit, now.runs);
    const red = behind(runs, now.failed);
    const jobs = failedIn(red);
    const rerun = ranAgain(runs);
    const left = rerun && namesIn(red.filter((run) => run.run_attempt === 1));
    const known = new Set(jobs.map((job) => job.name));
    return {
      reason: plain(`${reason}${detail(jobs, rerun, left, refused)}`, REASON_LIMIT),
      // A check no workflow run reported (another service's) has no job: its own name stands.
      failedJobs: [
        ...new Set([
          ...jobs.map((job) => (isCut(job) ? ending(job) : job.name)),
          ...names.filter((name) => !known.has(name)),
        ]),
      ],
      logs: jobs.slice(0, LOGS).map(logOf),
      ...ranBefore(rerun),
    };
  } catch (error) {
    const why = plain(`the failed jobs could not be read: ${error.message}`, 300);
    return {
      reason: plain(`${reason}${detail([], undefined, [], refused)}`, REASON_LIMIT),
      failedJobs: names,
      logs: [{ job: names.join(", "), tail: [why] }],
    };
  }
}

/** The output `rerun`: each job that ran again with how it ended before that. */
const ranBefore = (rerun) =>
  rerun === undefined ? {} : { rerun: rerun.length > 0 ? rerun.map(ending) : [UNNAMED] };

/** Whether the forge says the pull request conflicts with its target: it then runs no check. */
const conflicts = (url) => ask(HOST, READ, { url }, "")?.resource?.mergeable === "CONFLICTING";

/**
 * One look at the reviewed commit: `{ checks, reason }`, with how it stands (`now`) when it is
 * red, or `{ waiting }`. `again` is whether a red one may have its failed jobs run again.
 */
function look(at, commit, again) {
  const short = commit.slice(0, 12);
  const required = requiredChecks(at.base);
  if (required.length === 0)
    return { checks: "unused", reason: `the rules of ${at.base} require no check` };
  const now = standing(readCommit(commit), required);
  if (now.state === "green")
    return {
      checks: "green",
      reason: `the required checks passed on ${short}`,
      rerun: rerunOf(commit, now.runs),
    };
  if (now.state === "failed") {
    const names = now.failed.map((check) => check.name).join(", ");
    // The forge checks the change on top of the base: a red base is not this change's to mend.
    const there = failing(readLanded(at.base), required);
    if (now.failed.every((check) => there.has(check.name)))
      return {
        checks: "unused",
        reason: plain(`${at.base} itself fails what failed on ${short}: ${names}`, 500),
      };
    const { refused, ...wait } = again ? onceMore(at, commit, now) : {};
    if (wait.waiting !== undefined) return wait;
    const reason = plain(`required checks failed on ${short}: ${names}`, 500);
    return { checks: "red", reason, now, refused };
  }
  if (now.state === "none" && conflicts(at.url))
    return {
      checks: "unused",
      reason: `the pull request conflicts with ${at.base}, so the forge runs no checks on ${short}`,
    };
  return waitFor(short, rerunOf(commit, now.runs));
}

/** The outcome of this run, or `{ waiting }` to look again later. */
function step(env) {
  const at = settings(env);
  const commit = reviewed();
  const approved = at.review.verdict === "approved";
  const before = sentBack(at.file, commit);
  let seen;
  try {
    seen = look(at, commit, approved && !before);
  } catch (error) {
    // Nothing the forge does here is worth failing the task for: the limit ends the wait.
    seen = { waiting: plain(`early checks: the forge did not answer (${error.message})`, 200) };
  }
  if (seen.waiting !== undefined) {
    // The second result is to decide, so there is more time for it, counted from the review too.
    const limit = seen.rerun === undefined ? at.limit : 2 * at.limit;
    if (Date.now() < at.started + limit * 1000) return { waiting: seen.waiting };
    const why = seen.waiting.replace(/^early checks: /, "");
    seen = {
      checks: "unused",
      reason: `the checks were not waited for after ${limit} seconds: ${why}`,
      rerun: seen.rerun,
    };
  }
  const outcome = {
    result: approved ? "deliver" : "implement",
    review: at.review,
    commit,
    checks: seen.checks,
    reason: seen.reason,
    ...ranBefore(seen.rerun),
  };
  if (seen.checks !== "red") return outcome;
  if (before)
    return {
      ...outcome,
      reason: `${seen.reason}; this commit was sent back for its checks before and is unchanged, so the review's verdict decides`,
    };
  return { ...outcome, result: "implement", ...failures(commit, seen) };
}

try {
  const outcome = step(process.env);
  writeFileSync(process.env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
  if (outcome.waiting !== undefined) {
    process.stdout.write(`${outcome.waiting}\n`);
    process.exitCode = RETRY;
  }
} catch (error) {
  process.stderr.write(`early: ${error.message}\n`);
  process.exitCode = 1;
}
