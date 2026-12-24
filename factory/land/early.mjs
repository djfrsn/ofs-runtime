// Reads what the forge's checks said of the commit a review has just judged, and says where the
// task goes: the command of the stage `early_result` (docs/delivery.md, "The forge's checks beside
// the review"). The checks were started before the review by the stage `early_checks`, which
// pushes the task's branch and opens the draft pull request. This script pushes nothing and
// changes nothing on the forge. Each run looks once and exits:
//
//   0   the outputs file holds { "result", "review", "checks", "commit", "reason" }. `result` is
//       the stage to go to: `implement` or `deliver`. `review` is the review's { "verdict",
//       "findings" }, so the gate at the visit limit of `implement` still shows them; it is not
//       a `verdict` of its own, by which a reader of the log knows a review. `checks` is
//       green   the required checks passed: the review's verdict decides
//       red     they failed: `implement`, whatever the verdict, with the failed jobs in
//               `failedJobs` and the end of their output in `logs`. A commit is sent back for
//               its checks once: when the implementer changed nothing after that, the verdict
//               decides
//       unused  there is no result to use (the limit passed, none can come, or the base's newest
//               commit fails the same checks, so they say nothing of this change): the verdict
//               decides, and `reason` says why
//   75  the checks have not ended: { "waiting": "early checks: ..." }; run again later
//   1   a setting is missing or wrong, with one sentence on standard error.
//
// The reviewed commit is the HEAD of the task's worktree: a review changes no file. The checks are
// read of that commit by its id, so a result of any other commit is never taken for it. A second
// run and a run after a crash read the same things again (x-ofs.run.rerun). Whether a commit was
// sent back before is read from the outputs files of this stage's earlier visits, which the
// runtime keeps beside this one.
//
// Environment: PULL_REQUEST (from the outputs of `early_checks`), REVIEW_VERDICT and
// REVIEW_FINDINGS (from those of `review`, the findings as JSON), EARLY_LIMIT_SECONDS (how long after the start of the visit the checks are waited for, default
// 1800; the stage's own `retry.timeoutSeconds` has to be longer), LAND_BASE (the branch whose
// rules name the required checks, default main), and OFS_VISIT_STARTED_AT and OFS_OUTPUTS_FILE,
// which the runtime sets. The forge and the repository are those of `../poll/main.mjs`.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import { failing, HOST, readCommit, REPOSITORY, requiredChecks, standing } from "../poll/main.mjs";
import { answer, ask, gh, isFailed, jobsPath, logCall, plain, READ, runsPath } from "./queue.mjs";

const RETRY = 75;
/** Most failed jobs whose output is read, and most lines and characters of one: a prompt gets it. */
const LOGS = 6;
const LOG_LINES = 60;
const LOG_CHARS = 3000;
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
    limit,
    ends: started + limit * 1000,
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

/** The failed jobs behind the failed checks by name, and the end of the output of each. */
function failures(commit, failed) {
  const names = failed.map((check) => check.name);
  let jobs;
  try {
    const behind = new Set(failed.map((check) => check.run));
    jobs = (answer(HOST, [runsPath(REPOSITORY, commit)], "").workflow_runs ?? [])
      .filter((run) => behind.has(run.id))
      .flatMap((run) => answer(HOST, [jobsPath(REPOSITORY, run.id, run.run_attempt)], "").jobs ?? [])
      .filter((job) => isFailed(job.conclusion));
  } catch (error) {
    const why = plain(`the failed jobs could not be read: ${error.message}`, 300);
    return { failedJobs: names, logs: [{ job: names.join(", "), tail: [why] }] };
  }
  return {
    // A check no workflow run reported (another service's) has no job: its own name stands.
    failedJobs: [...new Set([...jobs.map((job) => job.name), ...names])],
    logs: jobs.slice(0, LOGS).map(logOf),
  };
}

/** Whether the forge says the pull request conflicts with its target: it then runs no check. */
const conflicts = (url) => ask(HOST, READ, { url }, "")?.resource?.mergeable === "CONFLICTING";

/** One look at the reviewed commit: `{ checks, reason }`, with what failed, or `{ waiting }`. */
function look(at, commit, short) {
  const required = requiredChecks(at.base);
  if (required.length === 0)
    return { checks: "unused", reason: `the rules of ${at.base} require no check` };
  const now = standing(readCommit(commit), required);
  if (now.state === "green")
    return { checks: "green", reason: `the required checks passed on ${short}` };
  if (now.state === "failed") {
    const names = now.failed.map((check) => check.name).join(", ");
    // The forge checks the change on top of the base: a red base is not this change's to mend.
    const there = failing(readCommit(at.base), required);
    if (now.failed.every((check) => there.has(check.name)))
      return {
        checks: "unused",
        reason: plain(`${at.base} itself fails what failed on ${short}: ${names}`, 500),
      };
    return {
      checks: "red",
      reason: plain(`required checks failed on ${short}: ${names}`, 500),
      failed: now.failed,
    };
  }
  if (now.state === "none" && conflicts(at.url))
    return {
      checks: "unused",
      reason: `the pull request conflicts with ${at.base}, so the forge runs no checks on ${short}`,
    };
  return { waiting: `early checks: the required checks of ${short} have not ended` };
}

/** The outcome of this run, or `{ waiting }` to look again later. */
function step(env) {
  const at = settings(env);
  const commit = reviewed();
  let seen;
  try {
    seen = look(at, commit, commit.slice(0, 12));
  } catch (error) {
    // Nothing the forge does here is worth failing the task for: the limit ends the wait.
    seen = { waiting: plain(`early checks: the forge did not answer (${error.message})`, 200) };
  }
  if (seen.waiting !== undefined) {
    if (Date.now() < at.ends) return seen;
    const why = seen.waiting.replace(/^early checks: /, "");
    seen = {
      checks: "unused",
      reason: `the checks were not waited for after ${at.limit} seconds: ${why}`,
    };
  }
  const { failed, ...said } = seen;
  const outcome = {
    result: at.review.verdict === "approved" ? "deliver" : "implement",
    review: at.review,
    commit,
    ...said,
  };
  if (failed === undefined) return outcome;
  if (sentBack(at.file, commit))
    return {
      ...outcome,
      reason: `${said.reason}; this commit was sent back for its checks before and is unchanged, so the review's verdict decides`,
    };
  return { ...outcome, result: "implement", ...failures(commit, failed) };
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
