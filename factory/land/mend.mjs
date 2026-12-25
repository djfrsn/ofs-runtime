// Mends a target branch whose required check failed: the command of the stage `mend`, entered by
// the task that `../poll/main.mjs` starts (docs/delivery.md, "When the target branch is red").
// Scripts do everything but writing a fix. It never pushes and never changes a rule of the forge.
//
//   node mend.mjs           the whole of it: run the failed check again, find the commit, gather
//                           the facts, ask the strategy, act
//   node mend.mjs revert    a person answered `revert` at the gate: act on it (MEND_FACTS)
//   node mend.mjs asks      the gate's condition: exit code 0 when the answer was `ask`
//   node mend.mjs land      the landing's command under LAND_BY=direct: hands the landing slot
//                           this task holds to its own landing (`direct.mjs`)
//   node mend.mjs proven <target branch>
//                           before the delivery's check: exit code 0, with a sentence that says
//                           why, when the branch holds a revert whose tree needs no further check
//   node mend.mjs unasked <target branch> [<remote>]
//                           the `ship` gate's condition: exit code 0 when nobody has to be asked,
//                           because MEND_PROVEN_REVERT is `land` and the branch is a proven revert
//   node mend.mjs release   when the task ends: gives the slot back, and takes the task's change out
//                           of the line of those that wait to land (LAND_BATCH of `direct.mjs`)
//
// `proven` and `unasked` decide whether a check runs and whether a person is asked, so the factory
// runs them only while every file of `factory/` is the target's own (factory.yaml, at both). They
// take the target from OFS_TASK_BASE, which the runtime sets from its log, and never from the
// file below, which an agent of the task could write.
//
// The first two are run again later, with the exit codes of `queue.mjs`:
//
//   0   the outputs file holds { "result", "reason", "landings", "facts", "times" }, and as
//       `start` what an implementer does first when the branch was cut before the breakage.
//       `times` says when the check failed, when it was run again, when this script checked and
//       when it decided, and how many seconds each part took. `facts.decidedBy` is the job whose
//       second failure settled that the check failed again. The result is
//       revert   the task's branch holds the revert, as `commit`: deliver and land it
//       fix      an implementer fixes forward
//       ask      a person decides
//       flaky    the check passed when it was run again: nothing was changed
//       green    the target's newest commit passes the check already: nothing was changed
//   75  not there yet: { "waiting": "mend: ..." }; run again later
//   1   anything else, with one sentence on standard error.
//
// A tree is checked once, or not at all. When the revert's tree is that of an earlier commit of
// the target whose required checks all passed on the forge, that commit proves it: `provenBy` in
// the outputs. Any other tree is checked by LAND_CHECK, beside the forge's rerun, and the delivery
// and the landing take the result for as long as they hold the same tree.
//
// A run may be repeated after a stop: it decides from the forge and from git. What it keeps is
// one small file in the git folder of the task's worktree: when the forge was asked to run the
// check again, how the second failure was decided, the trees that were checked, and the last result,
// which the gates' conditions read.
//
// Environment: MEND_KEY (`<commit>:<check>`; without it the key of the item that started the
// task, read with `ofs show`), MEND_STRATEGY (the strategy's file, beside this one; default
// strategy.mjs), MEND_STRATEGY_TIMEOUT_SECONDS (default 10), MEND_SUSPECTS (how many commits back
// a green one is looked for, default 16), MEND_BISECT_CHECKS (default 5) and MEND_BISECT_SECONDS
// (default 7200), MEND_PROVEN_REVERT (`land`: a proven revert of the only suspect, after the rerun
// failed again, lands without the `ship` gate; `ask`, the default: a person is asked),
// MEND_LOOK_SECONDS (how often the forge's rerun is looked at while a check runs, default 20),
// MEND_HOLD_SECONDS (how long landings wait for this task at most, default
// 28800), and of the landing LAND_BY, LAND_BASE, LAND_REMOTE, LAND_CHECK,
// LAND_CHECK_TIMEOUT_SECONDS and LAND_SLOT_STALE_SECONDS, which mean what they do in `direct.mjs`.
import { spawn, spawnSync } from "node:child_process";
import {
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  HOST,
  readLanded,
  redChecks,
  REPOSITORY,
  requiredChecks,
  standing,
  unended,
} from "../poll/main.mjs";
import {
  check,
  DRIVERS,
  fetchTip,
  git,
  gitSaid,
  killTree,
  main as landDirect,
  landingPaths,
  plain,
  REASON_LIMIT,
  releaseSlot,
  seconds,
  tail,
  takeSlot,
  within,
  writeSlot,
} from "./direct.mjs";
import { forgetWaiting, noteWaiting } from "./waiting.mjs";
import { answer, BROKEN, gh, isFailed, jobsPath, LIMITED, rerunCall, runsPath } from "./queue.mjs";

const RETRY = 75;
const ANSWERS = ["revert", "fix", "ask"];
/**
 * How long the forge may still show the old attempt of a run it was asked to run again. After
 * that the check counts as not run again, and the mending goes on and says so.
 */
const RERUN_SETTLES_MS = 10 * 60_000;
/** What the forge says when a run may not run again because it has not ended. */
const NOT_ENDED = /already running|still running|in progress|not (?:yet )?(?:ended|completed|finished)/i;
/** How far back a commit with the tree of the revert is looked for, and how many are asked about. */
const PROOF_LOOK_BACK = 500;
const PROOF_ASKS = 5;
/** What the facts say of a rerun that failed, and of a commit nothing had to be compared with. */
const FAILED_AGAIN = "failed again";
const ONLY_SUSPECT = "the only suspect";
/** Most files and commits the written facts name; the strategy is given every file. */
const FILES_WRITTEN = 100;
const COMMITS_WRITTEN = 50;
/**
 * The process a held slot names. A landing takes a slot over when its process is gone, and no
 * process of this task lives as long as the task: this one is there as long as the machine is
 * up (the first process; on Windows the system's own).
 */
export const HOLDER = process.platform === "win32" ? 4 : 1;
/** Who commits a revert in a checkout that names nobody, as the runtime's own commits. */
const NOBODY = ["-c", "user.name=ofs-runtime", "-c", "user.email=ofs-runtime@localhost"];

/** Outcomes that end a run early. */
const wait = (text) => ({ waiting: plain(`mend: ${text}`, 200) });

function count(env, name, fallback) {
  const value = Number(env[name] || fallback);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`${name} is ${plain(env[name], 40)}; it is a whole number above 0`);
  return value;
}

/** What a git command printed, or an error that says what could not be done and what git said. */
function must(args, what, options) {
  const run = git(args, options);
  if (!run.ok) throw new Error(`git could not ${what}; run ofs retry${gitSaid(run)}`);
  return run.out;
}

// ---- The file this script keeps ----

/** Asked of git once: a run reads and writes the file some ten times and never leaves its worktree. */
let stateFile;
function statePath() {
  stateFile ??= join(
    must(["rev-parse", "--absolute-git-dir"], "find the task's worktree"),
    "ofs-mend.json",
  );
  return stateFile;
}

function readState() {
  try {
    return JSON.parse(readFileSync(statePath(), "utf8"));
  } catch {
    return {};
  }
}

/** Whole or not at all: a stop halfway must not lose which trees were checked. */
function writeState(more) {
  const file = statePath();
  writeFileSync(`${file}.next`, JSON.stringify({ ...readState(), ...more }));
  renameSync(`${file}.next`, file);
}

const now = () => new Date().toISOString();

/** Whole seconds from one time to another; undefined when one of them is not known. */
const between = (from, to) =>
  from === undefined || to === undefined
    ? undefined
    : Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));

/**
 * When each part of the mending was, and how many seconds it took. A part that did not happen is
 * left out: `rerun` when the forge ran nothing again, `check` when the tree was proven.
 */
function timesOf(decided) {
  const { began, failed, rerun, check: ran, bisection } = readState();
  return {
    failed,
    began,
    rerun,
    bisection,
    check: ran,
    decided,
    seconds: {
      untilBegan: between(failed, began),
      rerun: between(rerun?.asked, rerun?.ended),
      bisection: between(bisection?.started, bisection?.ended),
      check: between(ran?.started, ran?.ended),
      untilDecided: between(failed, decided),
    },
  };
}

// ---- The proof of a tree ----

/** Asks the forge; what it did not answer is marked, so the run can end and ask again later. */
function asked(question) {
  try {
    return question();
  } catch (error) {
    if (!error.fatal) error.unanswered = true;
    throw error;
  }
}

/** The outcome of `work`, or `{ waiting }` when the forge did not answer on the way. */
async function orLater(work) {
  try {
    return await work();
  } catch (error) {
    if (!error.unanswered) throw error;
    return wait(`the forge did not answer, asking again (${error.message})`);
  }
}

const treeOf = (commit) => must(["rev-parse", "--verify", `${commit}^{tree}`], "read a commit");

/**
 * The newest first-parent commit before `tip` that has this very tree and on which every required
 * check passed on the forge. The same tree is the same files, byte for byte.
 */
function provenBy(base, tree, tip) {
  const line = must(
    ["log", "--first-parent", "--skip=1", `--max-count=${PROOF_LOOK_BACK}`, "--format=%H %T", tip],
    "read the history",
  ).split("\n");
  const same = line.filter((one) => one.endsWith(` ${tree}`)).slice(0, PROOF_ASKS);
  if (same.length === 0) return undefined;
  return asked(() => {
    const required = requiredChecks(base);
    return same
      .map((one) => one.split(" ")[0])
      .find((sha) => standing(readLanded(sha), required).state === "green");
  });
}

/** Whether `tree` is exactly the revert of `suspect`, a commit of the target, on `tip`. */
function isRevert(tree, suspect, tip) {
  if (!/^[0-9a-f]{40,64}$/.test(suspect ?? "") || !within(suspect, tip)) return false;
  const made = git(["merge-tree", "--write-tree", `--merge-base=${suspect}`, tip, `${suspect}^1`]);
  return made.ok && made.out.split("\n")[0] === tree;
}

/**
 * Why `tree` needs no further check on `tip`, the newest commit of `base`, or undefined: it is the
 * tree of the revert this task left, and an earlier commit of the target proves it or the mend
 * stage's own check passed on it. `command` is the check that would run; without it, that of the
 * mend stage counts as the same. The kept file only says where to look: the proof is asked of the
 * forge again, and a check is taken from it for a true revert of a commit of the target alone.
 */
function vouchFor({ tree, command, base, tip }) {
  const { result, tree: left, proven: was, suspect, checked } = readState();
  if (result !== "revert" || tree !== left) return undefined;
  if (was !== undefined)
    try {
      const by = provenBy(base, tree, tip);
      if (by !== undefined)
        return `no check ran: the tree is that of ${by}, an earlier commit of ${base} whose required checks all passed on the forge`;
    } catch {
      // Not answered now: the check runs.
    }
  const ran = checked?.[tree];
  if (!ran?.ok || (command !== undefined && command !== ran.command)) return undefined;
  if (!isRevert(tree, suspect, tip)) return undefined;
  return `the mend stage's check: it passed on this same tree at ${ran.ended}`;
}

/** The tree of the task's branch, when the worktree holds nothing else. */
const cleanTree = () =>
  must(["status", "--porcelain"], "read the task's worktree") === "" ? treeOf("HEAD") : undefined;

/** The target's newest commit as the runtime's log has it, which the task's branch has to hold. */
function loggedTip(env) {
  const tip = env.OFS_TASK_BASE ?? "";
  if (!/^[0-9a-f]{40,64}$/.test(tip) || !within(tip, "HEAD"))
    throw new Error("OFS_TASK_BASE names no commit that this branch holds");
  return tip;
}

/** Before the delivery's check: says why the branch needs none, or ends with 1. */
function proven(env, base) {
  const why = vouchFor({ tree: cleanTree(), base, tip: loggedTip(env) });
  if (why === undefined) process.exitCode = 1;
  else process.stdout.write(`mend: ${why}\n`);
}

/** Whether the factory's file, beside which this script stands, lets a proven revert land. */
function fileSaysLand() {
  const file = join(dirname(fileURLToPath(import.meta.url)), "..", "factory.yaml");
  const said = [...readFileSync(file, "utf8").matchAll(/^\s*MEND_PROVEN_REVERT:(.*)$/gm)];
  return said.length === 1 && /^\s*["']?land["']?\s*(#.*)?$/.test(said[0][1]);
}

/**
 * The `ship` gate stays closed (exit code 0) for a revert an earlier commit proves, of the only
 * suspect, after the rerun failed again, on the target's newest commit. The kept file can only add
 * a reason to ask: the setting is read from the factory's file too, and the proof is asked of the
 * forge. A landing that did not work out is a person's to look at.
 */
function unasked(env, base, remote = "origin") {
  const state = readState();
  const tree = cleanTree();
  const may =
    state.result === "revert" && state.unasked === true && state.landing === undefined;
  const tip = loggedTip(env);
  const by =
    may && tree === state.tree && fileSaysLand() && fetchTip(remote, base) === tip
      ? provenBy(base, tree, tip)
      : undefined;
  if (by === undefined) process.exitCode = 1;
  else process.stdout.write(`mend: nobody is asked: the revert is proven by ${by}\n`);
}

// ---- The landing slot ----

/** The slot's text when this task holds it between its commands. */
function heldText(paths, task) {
  try {
    const text = readFileSync(paths.slot, "utf8");
    const holder = JSON.parse(text);
    return task !== "" && holder.task === task && holder.pid === HOLDER ? text : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Makes new landings wait while this task is open. Under LAND_BY=direct it takes the one slot
 * `direct.mjs` takes, and leaves it naming a process that stays, with a time ahead of now by
 * MEND_HOLD_SECONDS: past that and the slot's own bound a landing takes it over, so a hold that
 * nobody gave back ends by itself. While another landing has the slot, a record beside it says that
 * this task waits, and the landings that have not begun let it go first. Any other way of landing
 * has no slot. Returns what to say.
 */
function holdLandings(env) {
  const by = env.LAND_BY || "queue";
  if (by !== "direct")
    return { said: `landings are not held: LAND_BY is ${plain(by, 40)}, which has no slot to hold` };
  const task = env.OFS_TASK_ID ?? "";
  const paths = landingPaths();
  const hold = seconds(env, "MEND_HOLD_SECONDS", 28800);
  const bound = seconds(env, "LAND_CHECK_TIMEOUT_SECONDS", 1800);
  const stale = seconds(env, "LAND_SLOT_STALE_SECONDS", bound / 1000 + 600);
  const slot = takeSlot(paths, stale, task);
  if (slot.held) writeSlot(paths, slot, { pid: HOLDER, at: Date.now() + hold });
  if (heldText(paths, task) === undefined) {
    const head = must(["rev-parse", "HEAD"], "read the task's branch");
    noteWaiting(paths.dir, { task, head, cwd: process.cwd(), mend: true });
    return wait(`another change is landing${slot.by ? ` (task ${slot.by})` : ""}`);
  }
  forgetWaiting(paths.dir, task);
  return { said: "new landings wait until this task has landed or ended" };
}

/** Gives the slot back when this task holds it between its commands, and its place in the line. */
function releaseLandings(env) {
  const paths = landingPaths();
  forgetWaiting(paths.dir, env.OFS_TASK_ID ?? "");
  const text = heldText(paths, env.OFS_TASK_ID ?? "");
  if (text !== undefined) releaseSlot(paths, text);
  return text !== undefined;
}

/**
 * This task's own landing. The slot it holds is renamed to this process, which `direct.mjs`
 * reads as its own and takes over, so no other landing comes between. A landing that did not
 * end as merged holds the slot again, also when the hold was lost before it: the file this
 * script keeps says that the task is a mend task.
 */
async function landHeld(env) {
  if (env.LAND_BY !== "direct")
    throw new Error("mend.mjs land is for LAND_BY=direct; run queue.mjs for any other");
  const paths = landingPaths();
  const text = heldText(paths, env.OFS_TASK_ID ?? "");
  if (text !== undefined)
    writeSlot(paths, { mine: text }, { pid: process.pid, at: Date.now() });
  const mends = text !== undefined || readState().result !== undefined;
  await landDirect(env, vouchFor, { mend: mends });
  if (!mends) return;
  let result;
  try {
    ({ result } = JSON.parse(readFileSync(env.OFS_OUTPUTS_FILE, "utf8")));
  } catch {
    // No outcome was written: the landing failed.
  }
  if (result === "merged") return;
  if (result !== undefined) writeState({ landing: result });
  holdLandings(env);
}

// ---- 1. The failed check, once more ----

/** The commit and the check this task is about, from the item that started it. */
function subject(env) {
  let key = env.MEND_KEY ?? "";
  if (key === "" && /^t-[a-z0-9]+$/.test(env.OFS_TASK_ID ?? "")) {
    const shown = spawnSync(`ofs show ${env.OFS_TASK_ID} --json`, {
      shell: true,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      timeout: 60_000,
    });
    try {
      key = JSON.parse(shown.stdout).trigger.key;
    } catch {
      // Said below: a task nobody's poll started names no item.
    }
  }
  const [, red, name] = /^([0-9a-f]{40,64}):(.+)$/s.exec(key) ?? [];
  if (red === undefined)
    throw new Error(
      "this task names no red commit: it is started by the automation self-healing; for one started by hand, set MEND_KEY to <commit>:<check> in the stage's x-ofs.run.env",
    );
  return { red, name };
}

/** The jobs of one attempt of a workflow run that have ended as failed, as the forge has them. */
const failuresOf = (run, attempt) =>
  (answer(HOST, [jobsPath(REPOSITORY, run, attempt)], "").jobs ?? []).filter((job) =>
    isFailed(job.conclusion),
  );

/** A failed job in words: its name, with the step that failed. */
function inWords(job) {
  const step = (job.steps ?? []).find((s) => isFailed(s.conclusion))?.name;
  return step ? `${job.name}: ${step}` : job.name;
}

const failedJobs = (run, attempt) => failuresOf(run, attempt).map(inWords);

/**
 * Asks the forge once to run the failed jobs of `runs` again: `{ waiting }`, always. A run that
 * has not ended is refused for that alone, so it is not counted as asked: the next look asks again.
 */
function askAgain(runs, name) {
  let refused;
  let early = false;
  const { rerun } = readState();
  // Before the request: after a stop just behind it the next look still knows which runs to read.
  writeState({ rerunOf: runs.map((run) => run.id) });
  for (const run of runs) {
    try {
      gh(HOST, rerunCall(HOST, REPOSITORY, run.id), "");
      writeState({ rerun: { asked: rerun?.asked ?? now() } });
    } catch (error) {
      if (error.fatal || LIMITED.test(error.message) || BROKEN.test(error.message)) throw error;
      // Also when it runs already (a stop just after the last ask): the next looks tell.
      if (NOT_ENDED.test(error.message)) early = true;
      // Past the time it is given, any other refusal is what the facts say.
      else refused = plain(error.message, 200);
    }
  }
  if (early) return wait(`${name} failed and its run has not ended; asking for the rerun again later`);
  writeState({ rerunAsked: Date.now(), refused });
  return wait(
    refused === undefined
      ? `${name} failed; the forge runs its failed jobs once more`
      : `${name} failed; the forge did not take the request to run it again (${refused})`,
  );
}

/** Notes when the rerun ended, by the forge's own time, where no one job decided. */
function rerunEnded(ended) {
  writeState({ rerun: { ...readState().rerun, ended: ended ?? now() } });
}

/**
 * Whether what failed has failed again, from the second attempt of `runs` as far as it has come:
 * the facts, or undefined when no job says so yet. The first job that failed in both attempts
 * decides, whatever else still runs. Every job of a run behind a required check is taken to belong
 * to one, which `test/quality/time-ci.test.ts` holds for this repository's workflow. The decision
 * is kept: nothing the forge says later changes it.
 */
function failedTwice(runs, { name, url }) {
  const jobs = [];
  const twice = [];
  for (const run of runs.filter((one) => one.run_attempt > 1)) {
    const before = new Map(failuresOf(run.id, 1).map((job) => [job.name, job]));
    const second = failuresOf(run.id, 2);
    jobs.push(...second.map(inWords));
    // The forge lists a job it did not run again in the later attempt too, with its old times.
    const ranAgain = (job) =>
      Date.parse(job.started_at) >= Date.parse(before.get(job.name)?.completed_at);
    twice.push(...second.filter(ranAgain));
  }
  const [first] = twice.toSorted((a, b) => Date.parse(a.completed_at) - Date.parse(b.completed_at));
  if (first === undefined) return undefined;
  const decision = { check: name, url, jobs, rerun: FAILED_AGAIN, decidedBy: inWords(first) };
  writeState({ rerun: { ...readState().rerun, ended: first.completed_at }, decision });
  return decision;
}

/** `failedTwice` while the required checks have not ended, of the runs the forge was asked for. */
function failedAlready({ red, name }, commit, required) {
  const { rerunOf } = readState();
  if (rerunOf === undefined) return undefined;
  try {
    const listed = answer(HOST, [runsPath(REPOSITORY, red)], "").workflow_runs ?? [];
    const shown = redChecks(commit, required);
    const { url } = shown.find((one) => one.name === name) ?? shown[0] ?? {};
    return failedTwice(
      listed.filter((run) => rerunOf.includes(run.id)),
      { name, url },
    );
  } catch (error) {
    if (error.fatal) throw error;
    // Not answered: the checks have not ended either way, and the next look asks again.
    return undefined;
  }
}

/**
 * The required checks of the red commit after one more run of what failed: `{ waiting }`,
 * `{ flaky }` with the jobs that had failed, or how it failed again.
 */
function onceMore({ red, name }, required) {
  const { decision } = readState();
  if (decision !== undefined) return decision;
  const commit = readLanded(red);
  const stands = standing(commit, required);
  const [first] = redChecks(commit, required);
  if (first?.completed && readState().failed === undefined) writeState({ failed: first.completed });
  if (stands.state === "pending" || stands.state === "none")
    return (
      failedAlready({ red, name }, commit, required) ??
      wait(`the checks of ${red.slice(0, 12)} have not ended`)
    );
  const listed = answer(HOST, [runsPath(REPOSITORY, red)], "").workflow_runs ?? [];
  if (stands.state === "green") {
    const again = listed.filter((run) => stands.runs.includes(run.id) && run.run_attempt > 1);
    if (again.length > 0) rerunEnded(stands.ended);
    return { flaky: again.flatMap((run) => failedJobs(run.id, run.run_attempt - 1)) };
  }
  const failed = stands.failed.find((one) => one.name === name) ?? stands.failed[0];
  const behind = new Set(stands.failed.map((one) => one.run));
  const runs = listed.filter((run) => behind.has(run.id));
  const facts = (rerun) => ({
    check: failed.name,
    url: failed.url,
    jobs: runs.flatMap((run) => failedJobs(run.id, run.run_attempt)),
    rerun,
  });
  if (runs.length === 0)
    return facts("not run again: no workflow run of the forge reported the check");
  const twice = failedTwice(runs, failed);
  if (twice !== undefined) return twice;
  if (runs.some((run) => run.status !== "completed")) {
    // A refusal from while it ran says nothing about later: it is asked again when it has ended.
    if (readState().refused !== undefined) writeState({ rerunAsked: undefined, refused: undefined });
    return wait(`${failed.name} failed and its run has not ended`);
  }
  const once = runs.filter((run) => run.run_attempt === 1 && isFailed(run.conclusion));
  if (once.length === 0) {
    rerunEnded(stands.ended);
    return facts(FAILED_AGAIN);
  }
  const { rerunAsked, refused } = readState();
  if (rerunAsked === undefined) return askAgain(once, failed.name);
  if (Date.now() - rerunAsked <= RERUN_SETTLES_MS)
    return wait(`${failed.name} failed; the forge was asked to run its failed jobs once more`);
  return facts(`not run again: ${refused ?? "the forge did not start it"}`);
}

// ---- 2. The commit ----

let working;
let stopped = false;
/** The rerun passed while this script looked for the commit: nothing more is checked. */
let abandoned = false;

/** Where this task's scratch worktree is; never under the name of a landing's. */
function scratch(env) {
  const { trees } = landingPaths();
  const name = basename(trees).replace("ofs-land-", "ofs-mend-");
  return join(dirname(trees), `${name}${env.OFS_TASK_ID || "hand"}`);
}

/** Removes what an earlier run of this task left at `tree`. */
function clear(tree) {
  git(["worktree", "remove", "--force", tree]);
  // By name: a machine's temporary folder can hold a hundred thousand others.
  for (const left of [tree, `${tree}.log`])
    rmSync(left, { recursive: true, force: true, maxRetries: 3 });
  git(["worktree", "prune"]);
}

/** Runs `work` in a new worktree at `commit` and removes it. */
async function inWorktree(at, commit, work) {
  clear(at.tree);
  try {
    must(["worktree", "add", "--quiet", "--detach", at.tree, commit], "make a scratch worktree");
    return await work(at.tree);
  } finally {
    clear(at.tree);
  }
}

/** The factory's own check in `tree`, at most `bound` ms: whether it passed, and its end. */
async function runCheck(at, tree, bound) {
  const ran = await check(at.command, tree, bound, `${tree}.log`, (pid) => {
    working = pid;
  });
  working = undefined;
  if (abandoned) throw new Error("the check was stopped: the forge's rerun passed");
  if (stopped) throw new Error("the mending was stopped while a check ran; run ofs retry");
  if (!ran.started) throw new Error("LAND_CHECK could not be started; run ofs retry");
  return ran;
}

/** What this task's check said of `tree` before, if it ran on it. */
function saidOf(at, tree) {
  const said = readState().checked?.[tree];
  return said?.command === at.command ? said : undefined;
}

/**
 * `runCheck` on a worktree that holds `tree`, kept, so that no tree is checked twice. A run stopped
 * at a bound shorter than the check's own is not kept: it says nothing. `part` is the entry of the
 * times it belongs to.
 */
async function checkOf(at, dir, tree, bound, part) {
  if (abandoned) throw new Error("no check was started: the forge's rerun passed");
  const started = now();
  // A bisection is several checks and one part.
  const from = part === "bisection" ? (readState()[part]?.started ?? started) : started;
  try {
    const { ok, timedOut, output } = await runCheck(at, dir, bound);
    const said = { ok, timedOut, command: at.command, ended: now(), output: tail(output, 400) };
    if (!timedOut || bound === at.boundMs)
      writeState({ checked: { ...readState().checked, [tree]: said } });
    return said;
  } finally {
    writeState({ [part]: { started: from, ended: now() } });
  }
}

const title = (sha) => ({
  sha,
  title: plain(must(["log", "-1", "--format=%s", sha], "read a commit"), 200),
});

/**
 * The first-parent commits since the last one whose required checks were green, oldest first,
 * the red one last. `whole` is false when no green one was found within the bound.
 */
function suspectsOf(at, red, required) {
  const line = must(
    ["rev-list", "--first-parent", `--max-count=${at.suspects + 1}`, red],
    "read the history",
  ).split("\n");
  const suspects = [red];
  for (const sha of line.slice(1)) {
    if (standing(asked(() => readLanded(sha)), required).state === "green")
      return { suspects: suspects.toReversed(), whole: true };
    if (suspects.length === at.suspects) break;
    suspects.push(sha);
  }
  return { suspects: suspects.toReversed(), whole: false };
}

/**
 * The suspect that broke the check: the only one, or by bisection with the factory's own check.
 * The commit before the first suspect is green and the last is red, both by the forge. When
 * every check of the bisection passed, the last one is checked too: a check that does not fail
 * here cannot say which commit broke it.
 */
async function culprit(at, { suspects, whole }) {
  if (!whole)
    return { found: `not found: no green commit among the last ${at.suspects} before the red one` };
  if (suspects.length === 1) return { sha: suspects[0], found: ONLY_SUSPECT };
  if (at.command === "")
    return { found: "not found: several suspects and no LAND_CHECK to bisect with" };
  let checks = 0;
  const passes = async (sha) => {
    const tree = treeOf(sha);
    const said = saidOf(at, tree);
    const left = Math.min(at.boundMs, at.until - Date.now());
    if (checks >= at.bisectChecks || (said === undefined && left <= 0)) return undefined;
    checks += 1;
    const ran =
      said ?? (await inWorktree(at, sha, (dir) => checkOf(at, dir, tree, left, "bisection")));
    // Stopped at a bound it neither passed nor failed.
    return ran.timedOut ? undefined : ran.ok;
  };
  let good = -1;
  let bad = suspects.length - 1;
  let seen = false;
  while (bad - good > 1 || !seen) {
    const middle = bad - good > 1 ? Math.floor((good + bad) / 2) : bad;
    const passed = await passes(suspects[middle]);
    if (passed === undefined)
      return { found: `not found: the bisection stopped at its bound after ${checks} checks` };
    if (passed && middle === bad)
      return { found: `not found: the check does not fail here (${checks} checks)` };
    if (passed) good = middle;
    else {
      bad = middle;
      seen = true;
    }
  }
  return { sha: suspects[bad], found: `bisected in ${checks} checks` };
}

// ---- 3. The facts ----

function describe(sha) {
  const [name, ...body] = must(["log", "-1", "--format=%an%n%B", sha], "read the commit").split("\n");
  const text = body.join("\n");
  // The trailer the runner always reads, `ofs-task` or `Task` in any case. A tag of the factory's
  // own (`x-ofs.taskTag`) is not known here: this script does not read the factory's file.
  const line = /^(?:[Oo][Ff][Ss]-)?[Tt][Aa][Ss][Kk][ \t]*:[ \t]*(t-[a-z0-9]{4,16})\s*$/m;
  // Without one, "task t-..." or the branch of a task: a bare `t-shirts` is no task.
  const said = /\b(?:task |ofs\/(?:\S*-)?)(t-[a-z0-9]{6})(?![\w-])/;
  const task = (line.exec(text) ?? said.exec(text))?.[1];
  const files = git(["diff", "--name-only", "-z", "--no-renames", `${sha}^1`, sha]).out;
  return {
    ...title(sha),
    author: plain(name, 100),
    files: files.split("\0").filter(Boolean),
    ...(task ? { task } : {}),
  };
}

function revertMessage(at, suspect, subjectOf) {
  const lines = [
    `Revert "${suspect.title}"`,
    "",
    `This reverts commit ${suspect.sha}.`,
    "",
    `The required check "${plain(subjectOf.check, 200)}" failed on ${at.base} at ${subjectOf.red}.`,
  ];
  // Never a `Task:` line: that one says the commit is the task's own work.
  if (suspect.task) lines.push("", `Reverts-Task: ${suspect.task}`);
  return `${lines.join("\n")}\n`;
}

/**
 * The revert of `suspect` on `tip`, made in the scratch worktree, and whether it passes: because an
 * earlier commit proves its tree (`provenBy`), else by the check, which runs once for a tree. The
 * commit is an object no branch names yet.
 */
function tryRevert(at, suspect, subjectOf) {
  return inWorktree(at, subjectOf.tip, async (tree) => {
    const cwd = { cwd: tree };
    const merge = git(["rev-parse", "--verify", "--quiet", `${suspect.sha}^2`]).ok;
    const mainline = merge ? ["-m", "1"] : [];
    if (!git(["revert", "--no-commit", ...mainline, suspect.sha], cwd).ok)
      return { applies: false, passes: null, why: "git revert does not apply cleanly" };
    if (git(["diff", "--cached", "--quiet"], cwd).ok)
      return { applies: false, passes: null, why: "nothing of the commit is left to revert" };
    const named = git(["-c", "user.useConfigOnly=true", "var", "GIT_COMMITTER_IDENT"]).ok;
    must([...(named ? [] : NOBODY), "commit", "--quiet", "--no-verify", "-F", "-"], "commit the revert", {
      cwd: tree,
      input: revertMessage(at, suspect, subjectOf),
    });
    const commit = must(["rev-parse", "HEAD"], "read the revert", cwd);
    const files = treeOf(commit);
    const by = provenBy(at.base, files, subjectOf.tip);
    if (by !== undefined) return { applies: true, passes: true, provenBy: by, commit };
    if (at.command === "")
      return { applies: true, passes: null, why: "no LAND_CHECK to run on it", commit };
    const ran = saidOf(at, files) ?? (await checkOf(at, tree, files, at.boundMs, "check"));
    if (ran.ok) return { applies: true, passes: true, commit };
    const how = ran.timedOut ? "did not end within its bound" : "failed";
    const why = `the check ${how} with the revert: ${tail(ran.output, 400)}`;
    return { applies: true, passes: false, why, commit };
  });
}

// ---- 4. The strategy ----

/** Runs the strategy on the facts: its word, or `ask` with why it was not taken. */
function askStrategy(at, facts) {
  return new Promise((done) => {
    let printed = "";
    const own = process.platform !== "win32";
    const child = spawn(process.execPath, [at.strategy], {
      stdio: ["pipe", "pipe", "inherit"],
      // A group of its own, so that it can be ended with what it started.
      detached: own,
      windowsHide: true,
    });
    working = child.pid;
    const end = (word, why) => {
      clearTimeout(timer);
      working = undefined;
      done({ word, why });
    };
    const timer = setTimeout(() => {
      end("ask", `the strategy did not answer within ${at.strategyMs / 1000} seconds`);
      killTree(child.pid);
      child.stdout.destroy();
    }, at.strategyMs);
    // One that does not read the facts closes the pipe: no failure.
    child.stdin.on("error", () => {});
    child.stdin.end(JSON.stringify(facts));
    child.stdout.on("data", (chunk) => {
      printed = (printed + chunk.toString("utf8")).slice(0, 1000);
    });
    child.on("error", () => end("ask", "the strategy could not be started"));
    child.on("close", (code) => {
      const word = printed.trim();
      if (code !== 0) end("ask", `the strategy ended with exit code ${code}`);
      else if (!ANSWERS.includes(word))
        end("ask", `the strategy printed "${plain(word, 40)}", which is not revert, fix or ask`);
      else end(word, `the strategy answered ${word}`);
    });
  });
}

// ---- 5. The act ----

/**
 * Brings the checkout's own record of the target up to `tip`, as a fetch would. The runner reads
 * from it whether an ended task's work is in the target: in a target from before the breakage a
 * revert changes nothing, so the task would count as landed while the target is red.
 */
function recordTip(at, tip) {
  const ref = `refs/remotes/${at.remote}/${at.base}`;
  const known = git(["rev-parse", "--verify", "--quiet", ref]);
  if (!known.ok || known.out === tip || !within(known.out, tip)) return;
  // With the value it had: when a fetch moved it meanwhile, what that wrote stays.
  git(["update-ref", ref, tip, known.out]);
}

/** Puts the revert on the task's branch; a run after a stop finds the one it left. */
function leaveRevert(suspect, commit, tip) {
  const left = git(["log", "-1", "--format=%B", "HEAD"]).out;
  const there = left.includes(`This reverts commit ${suspect.sha}.`) && !within("HEAD", tip);
  if (!there && !within(commit, "HEAD") && !git(["merge", "--ff-only", "--quiet", commit]).ok)
    throw new Error(
      `the revert cannot be put on the task's branch, which holds commits or changes that ${tip.slice(0, 12)} does not: cancel this task and revert ${suspect.sha} by hand; the watch starts no second task for the same commit and check`,
    );
  return must(["rev-parse", "HEAD"], "read the task's branch");
}

/**
 * What an implementer has to do first when the branch was cut before the breakage. This script
 * does not move the branch: a task whose branch holds only the target's commits would count as
 * landed when it ends with nothing done.
 */
const startFrom = (at, tip) =>
  `This branch was cut before the breakage. First run "git merge --no-ff --no-commit ${tip}" and leave the merge uncommitted, with the fix on top: the runtime commits both. The other changes it brings are ${at.base}'s, not this task's.`;

/** What a person at the gate reads first: the commit, and whether its revert can be used. */
function inShort({ suspect, revert }) {
  if (suspect === null) return "";
  let state = `applies and does not pass (${revert.why})`;
  if (!revert.applies) state = `cannot be made (${revert.why})`;
  else if (revert.passes === true) state = "applies and passes the check";
  return `; the commit is ${suspect.sha.slice(0, 12)} "${plain(suspect.title, 100)}"; its revert ${plain(state, 200)}`;
}

/** The answer in force, after what the revert turned out to be, and why. */
function settle(word, why, revert, base) {
  if (word !== "revert") return { result: word, reason: why };
  if (!revert.applies || revert.passes !== true)
    return { result: "fix", reason: `${why}, and the revert cannot be used: ${revert.why}` };
  if (revert.provenBy === undefined) return { result: "revert", reason: why };
  return {
    result: "revert",
    reason: `${why}; no check runs for it: its tree is that of ${revert.provenBy}, an earlier commit of ${base} whose required checks all passed on the forge`,
  };
}

/** Acts on the answer and gives the stage's outputs. */
function act(at, { result, reason }, facts, revert, landings) {
  const more = result === "ask" ? inShort(facts) : "";
  const outcome = { result, reason: plain(`${reason}${more}`, REASON_LIMIT), landings };
  recordTip(at, facts.tip);
  if (result === "revert") {
    outcome.commit = leaveRevert(facts.suspect, revert.commit, facts.tip);
    const by = facts.revert.provenBy;
    if (by !== undefined) outcome.provenBy = by;
    // For the delivery's check, the landing and the `ship` gate's condition.
    writeState({
      suspect: facts.suspect.sha,
      tree: treeOf(outcome.commit),
      proven: by,
      unasked:
        readState().provenLands === true &&
        by !== undefined &&
        facts.found === ONLY_SUSPECT &&
        facts.rerun === FAILED_AGAIN,
    });
  }
  // A worktree is cut from what the checkout last fetched, which can be older than the breakage.
  else if (!within(facts.red, "HEAD")) outcome.start = startFrom(at, facts.tip);
  const files = facts.suspect?.files ?? [];
  if (files.length > FILES_WRITTEN)
    facts.suspect = {
      ...facts.suspect,
      files: files.slice(0, FILES_WRITTEN),
      fileCount: files.length,
    };
  return { ...outcome, facts };
}

// ---- The runs ----

function settings(env) {
  const at = {
    base: env.LAND_BASE || "main",
    remote: env.LAND_REMOTE || "origin",
    holds: env.LAND_BY === "direct",
    command: (env.LAND_CHECK ?? "").trim(),
    boundMs: seconds(env, "LAND_CHECK_TIMEOUT_SECONDS", 1800),
    bisectMs: seconds(env, "MEND_BISECT_SECONDS", 7200),
    lookMs: seconds(env, "MEND_LOOK_SECONDS", 20),
    provenLands: env.MEND_PROVEN_REVERT === "land",
    bisectChecks: count(env, "MEND_BISECT_CHECKS", 5),
    suspects: count(env, "MEND_SUSPECTS", 16),
    strategyMs: seconds(env, "MEND_STRATEGY_TIMEOUT_SECONDS", 10),
    strategy: resolve(
      dirname(fileURLToPath(import.meta.url)),
      env.MEND_STRATEGY || "strategy.mjs",
    ),
    tree: scratch(env),
  };
  // One bound for the whole run, which can look for the commit twice.
  at.until = Date.now() + at.bisectMs;
  if (!["", "land", "ask"].includes(env.MEND_PROVEN_REVERT ?? ""))
    throw new Error(
      `MEND_PROVEN_REVERT is ${plain(env.MEND_PROVEN_REVERT, 40)}; it is land or ask`,
    );
  if (!git(["check-ref-format", "--branch", at.base]).ok || at.base.startsWith("-"))
    throw new Error(`LAND_BASE is ${plain(at.base, 60)}; it is the name of a branch`);
  if (!/^\w[\w.-]*$/.test(at.remote))
    throw new Error(`LAND_REMOTE is ${plain(at.remote, 60)}; it is the name of a remote`);
  const limit = Number(env.OFS_STAGE_TIMEOUT_SECONDS) * 1000;
  if (at.command !== "" && limit > 0 && at.bisectMs + at.boundMs >= limit)
    throw new Error(
      `MEND_BISECT_SECONDS and LAND_CHECK_TIMEOUT_SECONDS together are ${(at.bisectMs + at.boundMs) / 1000} and the stage's x-ofs.run.timeoutSeconds is ${limit / 1000}, so it could be killed in the middle of a check: raise timeoutSeconds above their sum`,
    );
  // As a direct landing: each is a program git would start, and an agent can write it there.
  for (const scope of ["--local", "--worktree"])
    if (git(["config", scope, "--name-only", "--get-regexp", DRIVERS]).out !== "")
      throw new Error(
        "this checkout's git configuration sets a merge driver or a filter; mending does not run with one: remove it (git config --local --get-regexp '^(merge|filter)\\.'), then run ofs retry",
      );
  return at;
}

/** What the forge says before anything is looked for: an outcome, or how the check failed. */
function ofTheForge(env, about) {
  try {
    const required = requiredChecks(env.LAND_BASE || "main");
    return { required, again: onceMore(about, required) };
  } catch (error) {
    if (error.fatal) throw error;
    return wait(`the forge did not answer, asking again (${error.message})`);
  }
}

/**
 * What the target's newest commit says before anything is mended: the outcome `green`,
 * `{ waiting }`, or undefined when there is something to mend. It may hold the mending already,
 * by another task or a person, so its checks are waited for. Only while landings are held: then
 * it stands still and they end in minutes, where a queue would put a newer one on top each time.
 */
function ofTheTip(at, tip, required, landings) {
  const commit = asked(() => readLanded(tip));
  if (standing(commit, required).state === "green")
    return {
      result: "green",
      reason: `${at.base} is green again at ${tip}; nothing is left to mend`,
      landings,
    };
  if (at.holds && unended(commit, required))
    return wait(`the checks of ${at.base}'s newest commit, ${tip.slice(0, 12)}, have not ended`);
  return undefined;
}

/**
 * Finds the commit and tries its revert on `tip`: the facts, and the revert's commit. What it
 * checked is kept, so a second time on the same tip runs no check again.
 */
async function gather(at, about, required, again, tip) {
  const suspects = suspectsOf(at, about.red, required);
  const { sha, found } = await culprit(at, suspects);
  const facts = {
    target: at.base,
    tip,
    red: about.red,
    ...again,
    suspects: suspects.suspects.map(title),
    found,
    suspect: sha === undefined ? null : describe(sha),
    revert: { applies: false, passes: null, why: "the commit was not found" },
    landedAfter: [],
  };
  if (sha === undefined) return { facts };
  const { commit, ...revert } = await tryRevert(at, facts.suspect, facts);
  facts.revert = revert;
  facts.landedAfter = must(["rev-list", "--first-parent", `${sha}..${tip}`], "read the history")
    .split("\n")
    .filter(Boolean)
    .slice(0, COMMITS_WRITTEN)
    .map(title);
  return { facts, commit };
}

/** `gather` before the rerun has ended, for the checks it keeps: whether it came to its end. */
async function gatherAhead(at, about, required, tip) {
  try {
    if (tip !== about.red) {
      const newest = asked(() => readLanded(tip));
      if (standing(newest, required).state === "green") return;
    }
    await gather(at, about, required, { check: about.name }, tip);
    writeState({ ahead: tip });
  } catch (error) {
    if (stopped) throw error;
    // Abandoned, or something that is said when it is met again after the rerun.
  }
}

/** Resolves when `work` has ended or `ms` have passed: whether it ended. */
function endsWithin(work, ms) {
  let timer;
  const late = new Promise((done) => {
    timer = setTimeout(() => done(false), ms);
  });
  return Promise.race([work.then(() => true), late]).finally(() => clearTimeout(timer));
}

/**
 * Uses the time the forge takes: looks for the commit and checks its revert now, and looks at the
 * forge meanwhile. A rerun that passes stops the check with all it started. Returns what the
 * forge said last, once the check has ended.
 */
async function meanwhile(at, about, required, waiting) {
  const tip = at.command === "" ? undefined : fetchTip(at.remote, at.base);
  if (tip === undefined || readState().ahead === tip || !within(about.red, tip)) return waiting;
  let again = waiting;
  const work = gatherAhead(at, about, required, tip);
  while (!(await endsWithin(work, at.lookMs))) {
    if (again.waiting === undefined) continue;
    try {
      again = onceMore(about, required);
    } catch (error) {
      // Not answered: the next look asks again. Without a sign-in the next run says so.
      if (error.fatal) process.stderr.write(`mend: ${error.message}\n`);
    }
    if (again.flaky === undefined) continue;
    abandoned = true;
    killTree(working);
  }
  return again;
}

async function mend(env) {
  const at = settings(env);
  const about = subject(env);
  // The setting is this stage's; a revert a person asks for later (`mend.mjs revert`) reads it here.
  writeState({ began: readState().began ?? now(), provenLands: at.provenLands });
  const held = holdLandings(env);
  if (held.waiting !== undefined) return held;

  const forge = ofTheForge(env, about);
  if (forge.waiting !== undefined) return forge;
  const { required } = forge;
  let { again } = forge;
  if (again.waiting !== undefined) {
    again = await meanwhile(at, about, required, again);
    if (again.waiting !== undefined) return again;
    // Its checks may have used up this run's time, so a target that moved is for the next run.
    if (again.flaky === undefined && fetchTip(at.remote, at.base) !== readState().ahead)
      return wait(`${about.name} failed again; looking for the commit once more`);
  }
  const landings = held.said;
  if (again.flaky !== undefined) {
    const jobs = again.flaky.length > 0 ? again.flaky : [about.name];
    const reason = `the check is flaky: ${about.name} failed on ${about.red} and passed when it was run again; what had failed: ${jobs.join(", ")}`;
    return { result: "flaky", reason: plain(reason, REASON_LIMIT), check: about.name, jobs, landings };
  }

  const tip = fetchTip(at.remote, at.base);
  if (tip === undefined) return wait(`${at.base} could not be fetched from ${at.remote}, asking again`);
  if (!within(about.red, tip))
    throw new Error(`${at.base} does not hold ${about.red} any more; cancel this task`);
  const newest = tip === about.red ? undefined : ofTheTip(at, tip, required, landings);
  if (newest !== undefined) return newest;

  const { facts, commit } = await gather(at, about, required, again, tip);
  let said = { word: "ask", why: `the commit was ${facts.found}` };
  if (facts.suspect !== null) said = await askStrategy(at, facts);
  if (stopped) throw new Error("the mending was stopped; run ofs retry");
  return act(at, settle(said.word, said.why, facts.revert, at.base), facts, { commit }, landings);
}

/** A person answered `revert`: the revert on the target as it is now, checked if that moved. */
async function revertAsked(env) {
  const at = settings(env);
  const facts = JSON.parse(env.MEND_FACTS || "{}");
  const held = holdLandings(env);
  if (held.waiting !== undefined) return held;
  const why = "a person answered revert";
  if (!facts.suspect) {
    if (!facts.red) throw new Error("MEND_FACTS is not set to the facts of the stage mend");
    return act(at, settle("revert", why, facts.revert, at.base), facts, {}, held.said);
  }
  const tip = fetchTip(at.remote, at.base);
  if (tip === undefined) return wait(`${at.base} could not be fetched from ${at.remote}, asking again`);
  if (tip !== facts.tip) {
    // The answer can come long after the question.
    const required = asked(() => requiredChecks(at.base));
    const newest = ofTheTip(at, tip, required, held.said);
    if (newest !== undefined) return newest;
  }
  facts.tip = tip;
  // On the same tip the tree is the one the stage `mend` proved or checked: no check runs again.
  const { commit, ...revert } = await tryRevert(at, facts.suspect, facts);
  facts.revert = revert;
  return act(at, settle("revert", why, facts.revert, at.base), facts, { commit }, held.said);
}

/** Runs `work` and writes its outcome where the runtime reads it. */
async function outcomeOf(work, env) {
  if (!env.OFS_OUTPUTS_FILE)
    throw new Error("OFS_OUTPUTS_FILE is not set; run this as the command of a command stage");
  const outcome = await orLater(() => work(env));
  if (outcome.waiting !== undefined) {
    process.stdout.write(`${outcome.waiting}\n`);
    process.exitCode = RETRY;
  } else {
    outcome.times = timesOf(now());
    writeState({ result: outcome.result });
    // Nothing of this task will land.
    if (["flaky", "green"].includes(outcome.result)) releaseLandings(env);
    const { facts } = outcome;
    if (facts?.rerun) process.stdout.write(`mend: ${facts.check}: ${facts.rerun}\n`);
    if (facts?.found)
      process.stdout.write(`mend: the commit: ${facts.suspect?.sha ?? ""} ${facts.found}\n`);
    process.stdout.write(`mend: ${outcome.landings}\n`);
    process.stdout.write(`mend: ${outcome.result}: ${outcome.reason}\n`);
    const took = Object.entries(outcome.times.seconds).filter(([, value]) => value !== undefined);
    process.stdout.write(`mend: seconds: ${took.map((part) => part.join(" ")).join(", ")}\n`);
  }
  writeFileSync(env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
}

/** The gate opens for `ask`, and when what was answered cannot be read. */
function asks() {
  const { result } = readState();
  process.exitCode = result === undefined || result === "ask" ? 0 : 1;
}

function release(env) {
  if (releaseLandings(env)) process.stdout.write("mend: landings go on\n");
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  const [mode = "mend", branch = "", remote] = process.argv.slice(2);
  const env = { ...process.env };
  // The check it runs is the factory's whole suite, which must not read this stage's settings.
  if (mode === "mend" || mode === "revert")
    for (const name of Object.keys(env))
      if (/^(LAND|MEND)_/.test(name)) delete process.env[name];
  try {
    if (mode === "land") await landHeld(env);
    else if (mode === "release") release(env);
    else if (mode === "asks") asks();
    else if (mode === "proven" || mode === "unasked") {
      if (branch === "") throw new Error(`mend.mjs ${mode} needs the name of the target branch`);
      // A commit is what its id says, whatever this checkout would put in its place.
      process.env.GIT_NO_REPLACE_OBJECTS = "1";
      if (mode === "proven") proven(env, branch);
      else unasked(env, branch, remote);
    }
    else if (mode === "mend" || mode === "revert") {
      // A stop by signal ends the check with what it started and leaves through `finally`.
      for (const signal of ["SIGINT", "SIGTERM"])
        process.once(signal, () => {
          stopped = true;
          if (working === undefined) process.exit(1);
          killTree(working);
        });
      await outcomeOf(mode === "mend" ? mend : revertAsked, env);
    } else throw new Error(`${plain(mode, 40)} is not one of revert, asks, land, proven, unasked and release`);
  } catch (error) {
    process.stderr.write(`mend: ${error.message}\n`);
    process.exitCode = 1;
  }
}
