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
//       `rerun` is there when failed jobs ran again: each with how it ended before that.
//       `browser` is there when the change touches what the page is built from: what the browser
//       suite said of the commit, { "state", "reason", ... }. Its `state` is
//       green    it passed
//       red      it failed: `implement`, whatever the verdict, with the failed `tests` and their
//                errors. This counts as the one time a commit is sent back, as above
//       main     what failed is red on main where the branch stands, too: the verdict decides
//       missing  there is no result to use: the verdict decides, and its `reason` says why. With
//                `ran: false` no run was ever started. The stage `ship` puts it before the note
//   75  the checks or the browser run have not ended, or their failed jobs run again:
//       { "waiting": "early checks: ..." }; run again later
//   1   a setting is missing or wrong, with one sentence on standard error.
//
// When the review approved and the checks are red, the forge is asked once to run the failed jobs
// again, and the second result decides. That they ran again is read from the forge and kept
// nowhere else: a workflow run whose `run_attempt` is above one, by this script or by a person.
//
// The browser run was started by `early_started` and is read by `browser.mjs`. It has the same
// limits and the same one rerun, but only a commit that would go on waits for it: when the review
// or the required checks send the task back, the next commit has a run of its own.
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
// OFS_VISIT_STARTED_AT, OFS_TASK_BASE and OFS_OUTPUTS_FILE, which the runtime sets. The forge and the repository
// are those of `../poll/main.mjs`.
import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import {
  failing,
  HOST,
  readCommit,
  readLanded,
  requiredChecks,
  standing,
} from "../poll/main.mjs";
import { browserOf, changesPage } from "./browser.mjs";
import {
  behind,
  ending,
  endings,
  failedIn,
  isCut,
  LOGS,
  logOf,
  namesIn,
  onceMore,
  ranAgain,
  rerunOf,
  runsOf,
  UNNAMED,
  waitFor,
} from "./jobs.mjs";
import { ask, plain, READ, REASON_LIMIT } from "./queue.mjs";

const RETRY = 75;
/** The name of an outputs file: the stage and the visit. */
const OUTPUTS_NAME = /^(.+)-(\d+)\.json$/;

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
    from: env.OFS_TASK_BASE,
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

/** Whether an earlier visit of this stage sent `commit` back for its checks or its browser run. */
function sentBack(file, commit) {
  const [, stage, visit] = OUTPUTS_NAME.exec(basename(file)) ?? [];
  if (stage === undefined) return false;
  return readdirSync(dirname(file)).some((name) => {
    const [, of, number] = OUTPUTS_NAME.exec(name) ?? [];
    if (of !== stage || Number(number) >= Number(visit)) return false;
    try {
      const said = JSON.parse(readFileSync(join(dirname(file), name), "utf8"));
      const red = said.checks === "red" || said.browser?.state === "red";
      return red && said.commit === commit;
    } catch {
      return false;
    }
  });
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

/**
 * What `looks` says, within the limit of the wait: when it still waits after that, `late` makes the
 * result of the sentence that says so. `what` is what was waited for.
 */
function within(at, looks, what, late) {
  let seen;
  try {
    seen = looks();
  } catch (error) {
    // Nothing the forge does here is worth failing the task for: the limit ends the wait.
    seen = { waiting: plain(`early checks: the forge did not answer (${error.message})`, 200) };
  }
  if (seen.waiting === undefined) return seen;
  // The second result is to decide, so there is more time for it, counted from the review too.
  const limit = seen.rerun === undefined ? at.limit : 2 * at.limit;
  if (Date.now() < at.started + limit * 1000) return seen;
  const why = seen.waiting.replace(/^early checks: /, "");
  return late(`${what} not waited for after ${limit} seconds: ${why}`, seen.rerun);
}

/** Said of a red commit that is back unchanged. */
const UNCHANGED =
  "this commit was sent back for its checks before and is unchanged, so the review's verdict decides";

/** What the browser suite says of the commit; nothing when the change touches no page. */
function browserLook(at, commit, { again, goesBack }) {
  try {
    if (!changesPage(at.from)) return undefined;
  } catch (error) {
    return { state: "missing", reason: plain(error.message, 300) };
  }
  const missing = (reason) => ({ state: "missing", reason });
  const looks = () => browserOf(at, commit, at.from, again);
  const seen = within(at, looks, "the browser run was", missing);
  if (seen.waiting !== undefined && goesBack)
    return missing("the task goes back anyway, so the browser run was not waited for");
  return seen;
}

/** The outcome of this run, or `{ waiting }` to look again later. */
function step(env) {
  const at = settings(env);
  const commit = reviewed();
  const approved = at.review.verdict === "approved";
  const before = sentBack(at.file, commit);
  const again = approved && !before;
  const seen = within(at, () => look(at, commit, again), "the checks were", (reason, rerun) => ({
    checks: "unused",
    reason,
    rerun,
  }));
  if (seen.waiting !== undefined && !approved) return { waiting: seen.waiting };
  const red = seen.checks === "red" && !before;
  const goesBack = !approved || red;
  const browser = browserLook(at, commit, { again: again && !goesBack, goesBack });
  // Both are looked at before either is waited for, so that their failed jobs run again together.
  const waiting = seen.waiting ?? browser?.waiting;
  if (waiting !== undefined) return { waiting };
  const failed = browser?.state === "red" && !before;
  if (browser?.state === "red" && before) browser.reason = `${browser.reason}; ${UNCHANGED}`;
  return {
    result: goesBack || failed ? "implement" : "deliver",
    review: at.review,
    commit,
    checks: seen.checks,
    reason: seen.checks === "red" && before ? `${seen.reason}; ${UNCHANGED}` : seen.reason,
    ...ranBefore(seen.rerun),
    ...(red ? failures(commit, seen) : {}),
    ...(browser === undefined ? {} : { browser }),
  };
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
