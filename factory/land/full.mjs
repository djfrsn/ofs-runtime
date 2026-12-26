// The checks that stay before the landing for a change that is hard to take back: the command of the
// stage `full_checks` (docs/delivery.md, "Full checks before the landing"). A fixed list of paths
// decides, never a model. A change that touches none of them goes on at once and the forge is not
// asked anything. For any other this has the forge run the workflow `ci` on the task's branch, which
// is Linux and Windows there, and waits until it ended.
//
// The exit codes are those of `queue.mjs`; the outputs:
//
//   { "result": "go", "checks": "none" | "green" | "main", "reason", "run" }
//       main: only for a repair of main. What failed is not what it is there to mend, and main fails it
//   { "result": "red", "checks": "red", "reason", "run", "failures": [{ system, name, error }] }
//   { "result": "behind", "checks": "main", "reason", "run" }
//       main failed the same, and is mended by now: the branch has to take main in and be checked
//
// While main fails the same nothing is said of the change, so it waits for main to be mended. A task
// that repairs main waits for no repair: it would wait for itself, or two of them for each other.
//
// Failed jobs run once more before they count, and what passed then is in `flaky`. A run is found by
// its commit, so a second run of this script asks for nothing again; the one small file it keeps in
// the git folder says when it asked, for as long as the forge does not list the run yet.
//
// Environment: FULL_CHECK_PATHS (git pathspecs, separated by spaces), OFS_TASK_BASE, OFS_TASK_BRANCH
// and OFS_OUTPUTS_FILE, which the runtime sets.
import { readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { git, gitSaid, plain } from "./direct.mjs";
import { toMend } from "./mend.mjs";
import { gh } from "./queue.mjs";
import {
  askedRunsPath,
  failuresOf,
  HOST,
  mainRunsPath,
  namesOf,
  passed,
  rerun,
  runsAt,
  startCall,
  tested,
  unanswered,
  WORKFLOW,
} from "./runs.mjs";

const RETRY = 75;
const REASON = 1000;
const FAILURES = 10;
/** How long the forge may take to list a run it was asked for, or to begin one again. */
const SETTLES_MS = 5 * 60_000;

const wait = (text) => ({ waiting: plain(`full checks: ${text}`, 200) });

function must(args, what) {
  const run = git(args);
  if (!run.ok) throw new Error(`git could not ${what}; run ofs retry${gitSaid(run)}`);
  return run.out;
}

const stateFile = () =>
  join(must(["rev-parse", "--absolute-git-dir"], "find the task's worktree"), "ofs-full-checks.json");

/** When this commit's run, or its second attempt, was asked for; undefined when it was not. */
function askedFor(what) {
  try {
    const kept = JSON.parse(readFileSync(stateFile(), "utf8"));
    return kept.what === what ? kept.at : undefined;
  } catch {
    return undefined;
  }
}
const noteAsked = (what) => writeFileSync(stateFile(), JSON.stringify({ what, at: Date.now() }));

/** The changed files that `paths` names. */
export function listed(base, paths) {
  if (!base) throw new Error("the task's log holds no base commit to compare with");
  const specs = paths.split(/\s+/).filter(Boolean);
  if (specs.length === 0) throw new Error("FULL_CHECK_PATHS is not set; it is the list of paths");
  return must(["diff", "--name-only", "-z", "--no-renames", base, "HEAD", "--", ...specs], "list the changed files")
    .split("\0")
    .filter(Boolean);
}

const failedIn = (run) =>
  new Set(run === undefined || passed(run) ? [] : failuresOf(run).map(({ key }) => key));

function look(env) {
  const files = listed(env.OFS_TASK_BASE, env.FULL_CHECK_PATHS ?? "");
  if (files.length === 0)
    return { result: "go", checks: "none", reason: "the change touches no path of the list" };
  const commit = must(["rev-parse", "HEAD"], "read the task's branch");
  const short = commit.slice(0, 12);
  const why = `the change touches ${plain(files.join(", "), 200)}`;
  const [run] = runsAt(askedRunsPath(commit));
  if (run === undefined) {
    const at = askedFor(commit);
    if (at === undefined || Date.now() - at > SETTLES_MS) {
      if (!env.OFS_TASK_BRANCH) throw new Error("OFS_TASK_BRANCH is not set");
      gh(HOST, startCall(WORKFLOW, env.OFS_TASK_BRANCH), "");
      noteAsked(commit);
    }
    return wait(`Linux and Windows were asked for on ${short}, because ${why}`);
  }
  if (run.status !== "completed") return wait(`Linux and Windows run on ${short}, because ${why}`);
  const seen = { run: run.html_url };
  if (passed(run)) {
    const flaky = run.run_attempt > 1 ? failuresOf({ ...run, run_attempt: 1 }) : [];
    if (flaky.length > 0) seen.flaky = flaky.map(({ system, name }) => `${plain(name, 300)} (${system})`);
    return { result: "go", checks: "green", reason: `Linux and Windows passed on ${short}; ${why}`, ...seen };
  }

  const failures = tested(run) ? failuresOf(run) : [];
  const again = `${commit} again`;
  let unsure = "";
  if (run.run_attempt === 1) {
    const at = askedFor(again);
    if (at === undefined) {
      const refused = rerun(run);
      if (refused === undefined) noteAsked(again);
      else unsure = `; not run again: ${refused}`;
    }
    if (unsure === "" && (at === undefined || Date.now() - at <= SETTLES_MS))
      return wait(`what failed on ${short} runs once more: ${namesOf(failures, 100)}`);
  }
  if (!tested(run)) throw new Error(`the forge's run of ${short} was cancelled: ${run.html_url}; run it again there, then ofs retry`);
  // Main as it is now, and main as the task's branch holds it.
  const main = runsAt(mainRunsPath).filter(tested);
  const held = main.find(({ head_sha }) => git(["merge-base", "--is-ancestor", head_sha, "HEAD"]).ok);
  const failsNow = failedIn(main[0]);
  const failedThen = failedIn(held);
  const mends = toMend();
  const its = new Set(mends?.map(({ key }) => key));
  // Another repair's, and it hides nothing of this one.
  const others = failures.filter(
    ({ key, blind }) => mends !== undefined && !its.has(key) && !blind && failsNow.has(key),
  );
  const left = failures.filter((failure) => !others.includes(failure));
  if (left.length === 0)
    return {
      result: "go",
      checks: "main",
      reason: plain(`what this repair is there to mend is gone on ${short}; main fails these too, and they are another repair's: ${namesOf(others, 600)}`, REASON),
      ...seen,
    };
  const own = left.filter(({ key }) => (failsNow.has(key) ? mends !== undefined : !failedThen.has(key)));
  if (own.length === 0) {
    const names = namesOf(left, 100);
    if (left.some(({ key }) => failsNow.has(key)))
      return wait(`main has to be mended first, it fails the same: ${names}`);
    return {
      result: "behind",
      checks: "main",
      reason: `the branch holds a main that failed the same, and main is mended since: ${names}`,
      ...seen,
    };
  }
  return {
    result: "red",
    checks: "red",
    reason: plain(`failed on ${short}: ${namesOf(own, 600)}${unsure}`, REASON),
    ...seen,
    failures: own.slice(0, FAILURES).map(({ system, name, error }) => ({ system, name: plain(name, 300), error })),
  };
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  const { env } = process;
  try {
    if (!env.OFS_OUTPUTS_FILE)
      throw new Error("OFS_OUTPUTS_FILE is not set; run this as the command of a command stage");
    let outcome;
    try {
      outcome = look(env);
    } catch (error) {
      if (!unanswered(error)) throw error;
      outcome = wait(`the forge did not answer, asking again (${error.message})`);
    }
    writeFileSync(env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
    process.stdout.write(`${outcome.waiting ?? `full checks: ${outcome.result}: ${outcome.reason}`}\n`);
    if (outcome.waiting !== undefined) process.exitCode = RETRY;
  } catch (error) {
    process.stderr.write(`full: ${error.message}\n`);
    process.exitCode = 1;
  }
}
