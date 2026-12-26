// Lands a task's branch on its base branch on the strength of the factory's own check, without
// the forge's checks or its merge queue, and without a forge at all (docs/delivery.md, "Landing
// on the factory's own check"). The command of a command stage that is run again later, with the
// outputs and exit codes of `queue.mjs`:
//
//   0   { "result": "merged", "commit": "<the commit on the base branch>", "checked": "..." }
//       { "result": "behind", "reason": "..." }   take the base in and deliver again
//       { "result": "failed", "reason": "..." }   the check failed, or the remote refused the push
//       { "result": "broken", "reason": "..." }   only with LAND_RECHECK: the change fails the
//                                                 check, and not for a broken base
//   75  not there yet: { "waiting": "landing: ..." }; run again later
//   1   anything else, with one sentence on standard error.
//
// One run is one landing attempt: it takes the repository's landing slot, makes the commit that
// would be on the base (the base's tip from the remote plus this branch, squashed), checks it,
// and pushes it with a plain push, which the remote takes only while the base is still the tip
// that was checked. It never forces the base and never works around a rule of the remote.
//
// A forge shows a pull request as merged when the base holds the commit its branch is at. So just
// before that push the landing moves the pull request's branch to the commit that lands, with a
// lease on the commit it read there, and puts it back when the commit does not land.
//
// When the base moved meanwhile the landing keeps its slot and goes round again on the new tip,
// while the stage's limit leaves room for it. With LAND_MOVED_CHECK, a short check of what is new,
// it need not run the whole check again (docs/delivery.md, "When the base moves during a landing").
//
// With LAND_BATCH above 1 the landing that takes the slot also takes the changes that wait in it:
// one check on all of them together, one push of a commit for each (docs/delivery.md, "When several
// changes wait").
// `node direct.mjs release`, as a step at the task's end, says that the task waits no more.
//
// With LAND_RECHECK a failed check is looked into with short runs of what failed, not with more whole
// checks (docs/delivery.md, "When the landing check fails"). It was flaky, and the changes land; or
// the base fails it too, and the landing waits; or one change breaks it, which is `broken` and taken
// out, and the others land. Only a failure that cannot be run by itself has the whole check run on
// the first half of the changes, and so on down to this landing's own.
//
// Environment: LAND_BASE (the base branch; the pull request's when there is one, else `main`),
// LAND_REMOTE (default `origin`), LAND_CHECK (the command that checks the combination, run by this
// machine's shell in a temporary worktree; empty: the delivery's check counts, and only while the
// branch holds the base's tip), LAND_CHECK_TIMEOUT_SECONDS (default 1800), LAND_RECHECK (the
// command above, run as LAND_CHECK is; empty, the default: a failed check is `failed`),
// LAND_RECHECK_TIMEOUT_SECONDS (the bound of each of its runs; default the check's),
// LAND_MOVED_CHECK (a command that stands in for LAND_CHECK when that passed on an earlier tip in
// this run; empty, the default: LAND_CHECK runs again), LAND_MOVED_CHECK_TIMEOUT_SECONDS (its
// bound; default the check's), LAND_MOVED_MAX_TIMES and LAND_MOVED_MAX_COMMITS (LAND_CHECK runs
// again when the base moved more often, default 3, or by more commits, default 20, since it
// passed), LAND_MOVED_FULL_FILES (git pathspecs, separated by spaces: LAND_CHECK runs again when
// either side changed a file they match), LAND_BATCH (how many changes one check may cover; default
// 1), LAND_WAIT_STALE_SECONDS (a landing that waits and has not looked for this long counts as
// gone; default 600), LAND_SLOT_STALE_SECONDS (when a held slot is taken over, counted from the
// start of its landing's newest check; default the longest of the bounds plus 600), LAND_TITLE and
// LAND_BODY (the commit's message when there is no pull request to read), PULL_REQUEST (optional:
// its title and body name the commit, and after the push it gets a comment, and is closed when the
// forge does not show it as merged), and what the runtime sets: OFS_OUTPUTS_FILE, OFS_TASK_ID
// (whose slot it is) and OFS_STAGE_TIMEOUT_SECONDS (the stage's own limit, inside which the check's
// bound must fit, with two runs of LAND_RECHECK when that is set; each further run starts only
// while its bound fits as well).
//
// The commands get this environment without the landing's own settings (NOT_THE_CHECKS): a
// check can be the suite that tests this script. LAND_RECHECK gets LAND_RECHECK_OUTPUT, the file with
// the whole output of the run that failed (the check's, or its own with `rest`), and LAND_RECHECK_ON,
// what to run in the worktree it is started in:
//
//   change   what failed, alone, on the commit it failed on: 0 when it was flaky, with a last line
//            `flaky: <what>`; 90 when it cannot be run without the whole check
//   base     what failed, alone, on the base's tip
//   part     what failed, alone, on another commit with some of the changes
//   rest     the parts of the check that come after what failed, once that has passed
//
// The worktree is one and the same, put to another commit in between: what git ignores stays, so
// the command brings the installed packages and the build in line itself. LAND_MOVED_CHECK gets
// LAND_MOVED_FROM (the tip LAND_CHECK passed on), LAND_MOVED_TO (the tip now), LAND_MOVED_CHANGE
// (the branch's own commit; of a batch each branch's, with spaces between) and LAND_MOVED_FILES, a
// JSON file { "base": [paths], "change": [paths] }.
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  closeSync,
  existsSync,
  fstatSync,
  linkSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { setTimeout as pause } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import {
  dropReceipt,
  dropVerdict,
  failedTogether,
  forgetMoved,
  forgetOlder,
  forgetWaiting,
  movedBranches,
  noteMoved,
  noteWaiting,
  readReceipt,
  readVerdict,
  rememberFailed,
  waitingLandings,
  writeReceipt,
  writeVerdict,
} from "./waiting.mjs";

const RETRY = 75;
/** The longest reason written to the outputs, in characters: it goes into an agent's prompt. */
export const REASON_LIMIT = 1000;
/** The folder under the git common directory that holds the landing slot. */
export const SLOT_DIR = "ofs-land";
/** What the slot says when another landing holds it. */
export const SLOT_HELD = "landing: another change is landing";
/** What it says when this task's own landing, started before a restart, has not ended yet. */
export const SLOT_OWN =
  "landing: this change's landing from before a restart is still ending, asking again";
/** What it says while a task that mends the base waits for the slot too. */
export const MEND_FIRST = "landing: a task that mends the base goes first";
/** What it says when a change of its batch was cancelled or changed, and there is no time left. */
export const BATCH_LEFT =
  "landing: a change of the batch went away while it was checked, landing again";
/** What it says when `count` changes failed together, and there is no time to check fewer. */
export const batchFailed = (count) =>
  `landing: the check of ${count} changes together failed, landing fewer of them next`;
/** What a remote that refuses a push to an unmoved base is told to a person as. */
export const RULES =
  "its rules do not allow a direct landing (a protected branch, a required pull request or merge queue, a hook, or a sign-in that may not push there)";
/** Where the commit of a landing is kept until it is known to be on the base: `<this>/<head>`. */
const LANDED = "refs/ofs/landed";
/** How much of the check's output is kept while it runs; the reason is cut from its end. */
const TAIL_BYTES = 64 * 1024;
const WEEK_SECONDS = 7 * 24 * 3600;
const PULL_URL = /^https:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+\/pull\/\d+$/;
/** How long a base that failed the check is not checked again for the same two commits. */
const BASE_AGAIN_MS = 15 * 60_000;
/** What a further round leaves of the stage's limit, beside its checks: the fetch and the push. */
const ROOM_MS = 300_000;
/** The pauses between the looks at whether the forge shows a pull request as merged. */
const MERGED_PAUSES_MS = [1000, 2000, 4000];
/** What LAND_RECHECK ends with when what failed cannot be run without the whole check. */
const NOT_ALONE = 90;
/** How many failures one whole check may lead to: each a flaky one, or a change that is taken out. */
const LOOKS = 5;
/** How a shell says that it did not find a command or may not run it (`sh`, then `cmd.exe`). */
const NOT_RUN = [126, 127, 9009];
/** The settings of a merge driver or a filter: each names a program git would start. */
export const DRIVERS = "^(merge|filter)\\..+\\.(driver|clean|smudge|process)$";

/** One line of plain text, cut to `limit` characters. */
export function plain(text, limit) {
  const line = String(text ?? "")
    .replace(/[\p{Cc}\p{Cf}\s]+/gu, " ")
    .trim();
  return line.length > limit ? `${line.slice(0, limit - 1)}…` : line;
}

/** The end of `text` as one line of at most `limit` characters. */
export function tail(text, limit) {
  const line = plain(text, Number.MAX_SAFE_INTEGER);
  return line.length > limit ? `…${line.slice(line.length - limit + 1)}` : line;
}

/** One git command in this worktree, run to its end. Hooks and signing are off. */
export function git(args, options = {}) {
  const run = spawnSync(
    "git",
    [
      "-c",
      "core.hooksPath=/dev/null",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    {
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
      timeout: options.timeout ?? 120_000,
      cwd: options.cwd,
      input: options.input,
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    },
  );
  if (run.error?.code === "ENOENT")
    throw new Error("git is not on the PATH of the commands the runtime runs");
  return {
    ok: run.status === 0,
    status: run.status,
    out: (run.stdout ?? "").trim(),
    err: run.stderr ?? "",
  };
}

/** Most characters of git's own words in a sentence. */
const SAID_LIMIT = 200;

/**
 * What stands behind a sentence about a git command that failed: the first line of git's error, or
 * nothing when it printed none. A line that only warns or hints is passed over when there is
 * another. The sign-in of an address is left out.
 */
export function gitSaid({ err }) {
  const lines = err
    .split(/[\r\n]+/)
    .map((line) => plain(line.replace(/(:\/\/)[^\s/@]+@/g, "$1"), SAID_LIMIT))
    .filter(Boolean);
  const said = lines.find((line) => /^(?:fatal|error):/.test(line)) ?? lines[0];
  return said === undefined ? "" : `; git said: ${said}`;
}

/** What a git command printed, or an error that names the step, with git's own words behind it. */
function must(args, what) {
  const run = git(args);
  if (!run.ok) throw new Error(`git could not ${what}; run ofs retry${gitSaid(run)}`);
  return run.out;
}

/** Where this repository keeps its slot, and the temporary worktree of a check. */
export function landingPaths(cwd = process.cwd()) {
  const said = spawnSync("git", ["rev-parse", "--git-common-dir"], {
    cwd,
    encoding: "utf8",
  });
  if (said.status !== 0)
    throw new Error(
      "this command does not run in a git worktree; a direct landing needs the task's worktree",
    );
  // The native form: on Windows it also writes a short name out, however git spelled the path.
  const common = realpathSync.native(resolve(cwd, said.stdout.trim()));
  const key = createHash("sha256").update(common).digest("hex").slice(0, 16);
  return {
    dir: join(common, SLOT_DIR),
    slot: join(common, SLOT_DIR, "slot.json"),
    // Outside the repository's own folder: test runners and formatters skip what is under `.git`.
    // Named by this process as well, so a folder that a process an earlier landing left still
    // holds (its working directory, on Windows) never stands in this landing's way.
    trees: join(tmpdir(), `ofs-land-${key}-`),
    tree: join(tmpdir(), `ofs-land-${key}-${process.pid}`),
  };
}

/** Whether a process with this id is running on this machine. */
function alive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

/**
 * Whether the process with a slot's id is not the one that took it: it is this process, or it
 * started after the slot was taken (two seconds of margin: `ps` gives whole ones). Where that
 * cannot be read (Windows) it is not known, and the slot counts as held.
 */
function reused(holder) {
  if (holder.pid === process.pid) return true;
  if (process.platform === "win32") return false;
  const run = spawnSync("ps", ["-o", "lstart=", "-p", String(holder.pid)], {
    encoding: "utf8",
    timeout: 10_000,
    env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
  });
  const began = Date.parse(`${(run.stdout ?? "").trim()} UTC`);
  return Number.isFinite(began) && began > Number(holder.at) + 2000;
}

/**
 * Takes the landing slot: a file made only if it is not there (`wx`), holding this process and
 * the time. A slot whose process is gone, or that is older than `staleMs`, is taken over: it is
 * renamed away first, so of two processes that find it stale only one removes it, and a slot
 * that turns out to be another's new one is put back. Returns who holds it when it is held.
 *
 * The slot saves work, it does not carry the guarantee: two landings that both held it would
 * each check their own combination, and the remote would take only the first push.
 */
export function takeSlot(paths, staleMs, task) {
  mkdirSync(paths.dir, { recursive: true });
  const mine = JSON.stringify({ pid: process.pid, at: Date.now(), task });
  let left;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      writeFileSync(paths.slot, mine, { flag: "wx" });
      return { held: true, mine, left };
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
    let text;
    let holder;
    let made = 0;
    try {
      made = statSync(paths.slot).mtimeMs;
      text = readFileSync(paths.slot, "utf8");
      holder = JSON.parse(text);
    } catch {
      // Gone since the attempt (tried once more), or made and not written yet.
    }
    if (text === undefined) continue;
    // A slot that cannot be read was being written, or its writer was killed: its file's own
    // time says which.
    const readable = Number.isInteger(holder?.pid);
    const fresh = Date.now() - (readable ? Number(holder.at) || 0 : made) <= staleMs;
    // This task's own landing from before a restart. One run of a stage is alive at a time, so
    // it is ending or gone; its process id may be another program's by now.
    const own = readable && task !== "" && holder.task === task;
    const holds = !readable || (alive(holder.pid) && !(own && reused(holder)));
    if (fresh && holds)
      return own
        ? { held: false, own }
        : { held: false, by: plain(holder?.task, 80) };
    const aside = `${paths.slot}.${process.pid}.stale`;
    try {
      renameSync(paths.slot, aside);
    } catch {
      return { held: false, by: "" };
    }
    if (readFileSync(aside, "utf8") !== text) {
      try {
        linkSync(aside, paths.slot);
      } catch {
        // Somebody holds it again already.
      }
      rmSync(aside, { force: true });
      return { held: false, by: "" };
    }
    rmSync(aside, { force: true });
    // The check of a landing that was killed is in a process group of its own and may still
    // run, in the worktree this landing is about to remove.
    left = endLeftCheck(holder);
  }
  return { held: false, by: "" };
}

/** What a landing says when it ended the check an earlier one left running. */
export const CHECK_ENDED = "ended the check an earlier landing left running";

/** What a landing says when it could not show that a process is the check an earlier one left. */
export const CHECK_LEFT =
  "a check of an earlier landing may still be running: it could not be shown to be that check, so it was not stopped; its worktree is removed, so it fails by itself";

/**
 * What tells one process from any later one with the same id: when it started, and where
 * there are process groups that it leads its own, as a check does. Nothing on Windows.
 */
function identity(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return undefined;
  // Windows: not read. A check there is not found again from the slot (see `check`), so no
  // process is ever shown to be one, and none is ended.
  if (process.platform === "win32") return undefined;
  const run = spawnSync("ps", ["-o", "lstart=", "-o", "pgid=", "-p", String(pid)], {
    encoding: "utf8",
    timeout: 10_000,
    env: { ...process.env, LC_ALL: "C", TZ: "UTC" },
  });
  const words = run.status === 0 ? run.stdout.trim().split(/\s+/) : [];
  if (words.length < 2 || Number(words.at(-1)) !== pid) return undefined;
  return words.slice(0, -1).join(" ");
}

/**
 * Ends the check a slot that was taken over names, only when the process with that id is shown
 * to be that check: it started when the slot says (and leads its own group). A process id is
 * given to another program in time, and this script never ends one it cannot show is its own.
 * Returns what to say: that it was ended, or why a process that is there was left alone.
 * Nothing when no process has the id any more.
 */
function endLeftCheck(holder) {
  const pid = holder?.check;
  const left = (why) => `${CHECK_LEFT} (process ${pid}: ${why})`;
  if (process.platform === "win32" && Number.isInteger(pid))
    return left(
      "on Windows what a stopped landing's check started is not found again and is left to end by itself",
    );
  if (!alive(pid)) return undefined;
  if (typeof holder.checkStarted !== "string")
    return left(
      holder.checkStarted === null
        ? "when it started could not be read as the check began"
        : "the landing was stopped before it noted when its check started",
    );
  const now = identity(pid);
  if (now === undefined)
    return left(
      "when it started cannot be read now, or it does not lead a process group of its own",
    );
  if (now !== holder.checkStarted)
    return left(`it started at ${now}, the check at ${plain(holder.checkStarted, 40)}`);
  const failed = killTree(pid);
  return failed === undefined ? `${CHECK_ENDED} (process ${pid})` : left(failed);
}

/** Notes the running check in the slot, so a landing that takes the slot over can end it. */
function noteCheck(paths, slot, pid) {
  // The process first, at once: reading when it started takes a moment, and a landing
  // killed meanwhile must still have said which process its check is. Then when it started
  // (`null` when that cannot be read), without which no later landing ends it. The slot's age is
  // counted from here, so a landing of three checks is not taken over during the third.
  writeSlot(paths, slot, { at: Date.now(), check: pid, checkStarted: undefined });
  writeSlot(paths, slot, { check: pid, checkStarted: identity(pid) ?? null });
}

/** Writes `more` into this process's slot, whole or not at all. */
export function writeSlot(paths, slot, more) {
  const next = JSON.stringify({ ...JSON.parse(slot.mine), ...more });
  try {
    if (readFileSync(paths.slot, "utf8") !== slot.mine) return;
    const beside = `${paths.slot}.${process.pid}.next`;
    writeFileSync(beside, next);
    renameSync(beside, paths.slot);
    slot.mine = next;
  } catch {
    // The slot is no longer this process's; the check is still ended at its bound.
  }
}

/** Gives the slot back, if it is still this process's. */
export function releaseSlot(paths, mine) {
  try {
    if (readFileSync(paths.slot, "utf8") === mine) unlinkSync(paths.slot);
  } catch {
    // Taken over as stale, or gone: nothing of this process's is left to give back.
  }
}

/**
 * Removes this repository's temporary worktrees, this landing's and any an earlier one left,
 * and what git remembers of them. The caller holds the slot, so none is in use by a landing. A
 * folder a process still holds is left for a later landing to remove.
 */
function removeTree(paths) {
  let names = [];
  try {
    names = readdirSync(dirname(paths.trees));
  } catch {
    // No temporary folder to look in.
  }
  for (const name of names)
    if (name.startsWith(basename(paths.trees))) dropTree(join(dirname(paths.trees), name));
  git(["worktree", "prune"]);
}

function dropTree(tree) {
  git(["worktree", "remove", "--force", tree]);
  try {
    rmSync(tree, { recursive: true, force: true, maxRetries: 3 });
  } catch {
    // Held: this landing's own worktree has another name.
  }
}

/**
 * Ends the check started as process `pid` and what it started: its process group, which it
 * leads, or on Windows the processes whose chain of parents leads to it. Returns why it could
 * not, when the system's own tool said so.
 */
export function killTree(pid) {
  if (!Number.isInteger(pid) || pid <= 1) return undefined;
  if (process.platform === "win32") {
    const run = spawnSync("taskkill", ["/pid", String(pid), "/t", "/f"], {
      stdio: "ignore",
      windowsHide: true,
    });
    if (run.status !== 0)
      return `taskkill failed with ${run.error?.code ?? `exit code ${run.status}`}`;
  } else
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      // It ended by itself.
    }
  return undefined;
}

/** The check a landing is running, so a signal can end it with its children. */
let running;
/** A signal asked this landing to stop. */
let stopped = false;

/** The last `TAIL_BYTES` of the open file `fd`, as text. */
function lastOf(fd) {
  try {
    const size = fstatSync(fd).size;
    const kept = Buffer.alloc(Math.min(size, TAIL_BYTES));
    readSync(fd, kept, 0, kept.length, size - kept.length);
    return kept.toString("utf8");
  } catch {
    return "";
  }
}

/** What a landing is told and its check is not: the landing's own settings and its outputs. */
const NOT_THE_CHECKS = /^(LAND_\w+|MEND_\w+|PULL_REQUEST|OFS_OUTPUTS_FILE)$/i;

/** This process's environment without them: the check runs as it does anywhere else. */
function checkEnv() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !NOT_THE_CHECKS.test(name)),
  );
}

/**
 * Runs the factory's check in `cwd` by this machine's shell, to its end or to `timeoutMs`:
 * whether it passed, and the end of what it printed. Standard output and standard error go to
 * one file, `log`, in the order the check wrote them: read from two pipes, the last words of
 * one can arrive before the rest of the other, and the end is what a reader is shown. On
 * Windows two pipes are read into the file, so there the end can be the end of either. The
 * caller removes the file. `options` are more of what the command is started with.
 */
export function check(command, cwd, timeoutMs, log, started, options = {}) {
  return new Promise((done) => {
    let timedOut = false;
    let ended = false;
    // Not on Windows: started in a group of its own there, the check's output reached neither
    // a file nor a pipe, so it runs as a plain child and its two pipes are read. When this
    // script is killed, Windows ends the check's shell with it and what the shell started is
    // left with no parent: a later landing cannot find it and says so.
    const own = process.platform !== "win32";
    const out = openSync(log, "a+");
    const child = spawn(command, {
      cwd,
      env: checkEnv(),
      shell: true,
      // A process group of its own, so the check can be stopped at its bound with what it
      // started.
      detached: own,
      stdio: own ? ["ignore", out, out] : ["ignore", "pipe", "pipe"],
      windowsHide: true,
      ...options,
    });
    running = child;
    if (child.pid !== undefined) started(child.pid);
    for (const stream of [child.stdout, child.stderr])
      stream?.on("data", (chunk) => {
        if (!ended) writeSync(out, chunk);
      });
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);
    const end = (code, began) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      running = undefined;
      const output = lastOf(out);
      closeSync(out);
      done({ ok: code === 0 && !timedOut, code, timedOut, started: began, output });
    };
    child.on("error", () => end(null, false));
    child.on("close", (code) => end(code, true));
  });
}

/**
 * The pull request as `gh` reads it. Without `gh` on the PATH the landing goes on with git alone
 * and says so (`why`); a `gh` that is there and does not answer is asked again (`unread`), so a
 * moment of the forge's never lands a change on another base than its pull request's.
 */
function readPull(url) {
  if (url === "") return { why: "" };
  const run = spawnSync(
    "gh",
    [
      "pr",
      "view",
      url,
      "--json",
      "number,title,body,state,baseRefName,mergeCommit,headRefName,isCrossRepository",
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
  if (run.error?.code === "ENOENT") return { why: "gh is not on the PATH" };
  try {
    if (run.status === 0) return { pull: JSON.parse(run.stdout) };
  } catch {
    // Not an answer.
  }
  return { unread: true };
}

/**
 * The message of the commit on the base, as a squash merge of the forge writes it: the pull
 * request's title with its number and its body; without one, LAND_TITLE and LAND_BODY, or the
 * subject of the branch's first commit and the subjects of the others. The authors of the
 * branch's commits other than the committer are named as co-authors.
 */
function message(env, pull, tip, head) {
  const log = (format) =>
    git(["log", "--reverse", "--no-merges", `--format=${format}`, `${tip}..${head}`])
      .out.split("\n")
      .filter(Boolean);
  const subjects = log("%s");
  const title = pull?.title
    ? `${plain(pull.title, 200)} (#${pull.number})`
    : plain(env.LAND_TITLE, 200) ||
      subjects[0] ||
      `Land ${plain(env.OFS_TASK_BRANCH, 100) || head.slice(0, 12)}`;
  const body = pull
    ? String(pull.body ?? "")
    : (env.LAND_BODY ?? subjects.slice(1).map((s) => `- ${s}`).join("\n"));
  const me = git(["var", "GIT_COMMITTER_IDENT"]).out.replace(/>.*$/, ">");
  const others = [
    ...new Set([
      ...log("%an <%ae>"),
      ...log("%(trailers:key=Co-authored-by,valueonly,unfold)"),
    ]),
  ].filter((who) => who !== me && /<[^<>\s]+>$/.test(who));
  const text = [title, body.replace(/\r\n?/g, "\n").trim()].filter(Boolean);
  if (others.length > 0)
    text.push(others.map((who) => `Co-authored-by: ${who}`).join("\n"));
  return `${text.join("\n\n")}\n`;
}

/** The tip of `base` on the remote, read into this worktree's FETCH_HEAD only. */
export function fetchTip(remote, base) {
  const fetched = git(["fetch", "--quiet", "--no-tags", "--refmap=", remote, base]);
  if (!fetched.ok) return undefined;
  const tip = git(["rev-parse", "--verify", "--quiet", "FETCH_HEAD^{commit}"]);
  return tip.ok ? tip.out : undefined;
}

/** Whether `ancestor` is reachable from `commit`. */
export const within = (ancestor, commit) =>
  git(["merge-base", "--is-ancestor", ancestor, commit]).ok;

/** Removes the kept commits of landings older than a week: a run after a crash is long past. */
function forgetOld() {
  const now = Date.now() / 1000;
  const refs = git([
    "for-each-ref",
    "--format=%(refname) %(committerdate:unix)",
    LANDED,
  ]).out;
  for (const line of refs.split("\n").filter(Boolean)) {
    const [name, date] = line.split(" ");
    if (now - Number(date) > WEEK_SECONDS) git(["update-ref", "-d", name]);
  }
}

/** The checks a landing ran, as one line: each with the tip it ran on and how it ended. */
const listed = (ran) => tail(ran.join("; "), REASON_LIMIT);

/** What the comment on the pull request says of the checks of a landing. */
function checksInWords(at, checked) {
  const { ran, moved } = at.rounds;
  const times = moved === 1 ? "once" : `${moved} times`;
  const how = moved === 0 ? "did not move" : `moved ${times}`;
  return `It landed on the strength of ${checked}. Checks this landing ran: ${ran.length > 0 ? listed(ran) : "none"}. ${at.base} ${how} during the landing.`;
}

/**
 * The pull request's state and comments once the forge does not call it open any more, else as the
 * last look found it; nothing when `gh` never answered. The forge takes a moment to see the push:
 * `pauses` are those before each look after the first.
 */
async function settledPull(url, pauses) {
  let seen;
  for (const ms of [0, ...pauses]) {
    if (ms > 0) await pause(ms);
    const run = spawnSync("gh", ["pr", "view", url, "--json", "state,comments"], {
      encoding: "utf8",
      timeout: 10_000,
    });
    try {
      if (run.status === 0) seen = JSON.parse(run.stdout);
    } catch {
      // Not an answer.
    }
    if (seen !== undefined && seen.state !== "OPEN") break;
  }
  return seen;
}

/**
 * Tells the pull request what landed: a comment that names the commit and, in `checks`, what was
 * checked. With its branch `moved` to that commit the forge shows it as merged by itself; one that
 * is still open after a few looks, or after one when its branch was not moved, is closed with the
 * comment. One that is merged is only commented on, also when it became so just before the close. A
 * failure is only said.
 */
async function tellPull({ url, read, commit, base, checks, moved }) {
  if (url === "") return undefined;
  if (!read.pull) return `the pull request was left open: ${read.why}`;
  const { state } = read.pull;
  const waits = moved || state === "MERGED";
  // What was read before the check can be many minutes old.
  const seen =
    (await settledPull(url, waits ? MERGED_PAUSES_MS : [])) ?? (waits ? undefined : { state });
  if (seen === undefined)
    return "the pull request got no comment and was not closed: gh could not read it after the push";
  const landed = `Landed on ${base} as ${commit}`;
  const words = `${landed}, a squash of this branch. ${checks}`;
  const gh = (...args) =>
    spawnSync("gh", ["pr", ...args], { encoding: "utf8", timeout: 60_000 }).status === 0;
  const comment = (comments = []) => {
    // A run that was stopped after its comment is done again.
    if (comments.some((one) => String(one.body).startsWith(landed))) return undefined;
    return gh("comment", url, "--body", words)
      ? undefined
      : "the pull request got no comment: gh could not write it";
  };
  if (seen.state === "MERGED") return comment(seen.comments);
  if (seen.state !== "OPEN") return undefined;
  const why =
    "It was pushed directly, so the forge shows this pull request as closed and not as merged.";
  if (gh("close", url, "--comment", `${words} ${why}`)) return undefined;
  // `gh` refuses to close one that is merged, and writes no comment then.
  const now = await settledPull(url, []);
  return now?.state === "MERGED"
    ? comment(now.comments)
    : "the pull request was left open: gh could not close it";
}

/**
 * The commit each of `branches` is at on the remote and, under `HEAD`, the name of the remote's
 * default branch; nothing when the remote did not say.
 */
function remoteTips(remote, branches) {
  const refs = branches.map((name) => `refs/heads/${name}`);
  const run = git(["ls-remote", "--symref", remote, "HEAD", ...refs]);
  if (!run.ok) return undefined;
  const short = (ref) => ref.replace(/^refs\/heads\//, "");
  const tips = new Map();
  for (const [what, ref = ""] of run.out.split("\n").map((line) => line.split("\t")))
    if (ref !== "HEAD") tips.set(short(ref), what);
    else if (what.startsWith("ref: ")) tips.set("HEAD", short(what.slice(5)));
  return tips;
}

/**
 * The pull request's branch on the remote as `{ branch, was }`, with the commit it is at. Nothing of
 * it when the remote does not have it (a fork's, or no pull request was read) and when it is `base`
 * or the remote's default branch, which no landing moves this way. `{ unread }` when the remote did
 * not say, and `{ theirs }` when it is at a commit that the task's branch at `head` does not hold:
 * somebody pushed there, and moving it would throw that away.
 */
function pullBranch({ remote, base }, pull, head) {
  const branch = pull?.headRefName;
  if (!branch || pull.isCrossRepository) return {};
  const tips = remoteTips(remote, [branch]);
  if (tips === undefined) return { unread: true };
  const was = tips.get(branch);
  if (was === undefined || [base, tips.get("HEAD")].includes(branch)) return {};
  return within(was, head) ? { branch, was } : { theirs: `${branch} is at ${was}` };
}

/**
 * Puts a pull request's branch that a landing moved back to the commit it held. Whether it is off
 * the commit that did not land: a branch that somebody has moved on since is left as it is.
 */
function putBack(dir, { head, remote, branch, was, commit }) {
  const ref = `refs/heads/${branch}`;
  const lease = `--force-with-lease=${ref}:${commit}`;
  if (!git(["push", "--quiet", lease, remote, `${was}:${ref}`]).ok) {
    const tips = remoteTips(remote, [branch]);
    if (tips === undefined || tips.get(branch) === commit) return false;
  }
  forgetMoved(dir, head);
  return true;
}

/** What a landing says while a branch it moved could not be put back. */
const notBack = (remote) => ({
  waiting: `landing: ${remote} did not take the pull request's branch back to the commit it held, asking again`,
});

/**
 * Settles what landings that were stopped left: a pull request's branch at a commit that is not on
 * the base goes back. Answers whether this task's own could not be; another's is tried again by the
 * next landing. The caller holds the slot, so no landing is between its two pushes.
 *
 * A note is a file that anything on this machine can write, and following it is a forced push. So
 * one that names `base`, its own base or the remote's default branch as the branch to put back is
 * removed and never followed, and one of another remote is left to the landings on that remote.
 */
function settleMoved({ paths, task, remote, rounds }, base) {
  const moves = movedBranches(paths.dir).filter((move) => move.remote === remote);
  if (moves.length === 0) return false;
  const own = (move) => move.task === task;
  const tips = remoteTips(remote, moves.flatMap((move) => [move.branch, move.base]));
  if (tips === undefined) return moves.some(own);
  let stuck = false;
  for (const move of moves) {
    if ([base, move.base, tips.get("HEAD")].includes(move.branch)) {
      forgetMoved(paths.dir, move.head);
      rounds.kept.push(
        `a note to put ${plain(move.branch, 80)} back was removed and not followed: it is a base, not a pull request's branch`,
      );
      continue;
    }
    // A base that is gone from the remote holds nothing.
    const there = tips.has(move.base);
    const tip = there ? fetchTip(remote, `refs/heads/${move.base}`) : undefined;
    if (tip !== undefined && within(move.commit, tip)) forgetMoved(paths.dir, move.head);
    else if (((there && tip === undefined) || !putBack(paths.dir, move)) && own(move)) stuck = true;
  }
  return stuck;
}

/** What a landing says when a push got no answer: it may have arrived. */
const noAnswer = (remote) => ({
  waiting: `landing: ${remote} did not take the push or answer, asking again`,
});

/**
 * Moves the pull request's branch of each change of `group` to the commit that lands for it, all or
 * none, each only while it is still at the commit the landing read there: `{ moves }`, else
 * `{ refused }`, what the landing answers. Each move is noted first, so that one a stop leaves
 * behind is put back by the next landing. A remote that does not allow it takes nothing from the
 * landing: `moves` is empty then. The push to the base has to follow at once: the pull request's
 * checks begin with asking whether the base holds the commit (the job `landed` of `ci.yml`).
 */
function moveBranches({ remote, base, paths, rounds }, group) {
  const { dir } = paths;
  const moves = group
    .filter((one) => one.branch !== undefined)
    .map(({ task, head, branch, was, commit }) => ({
      task,
      head,
      remote,
      base,
      branch,
      was,
      commit,
    }));
  if (moves.length === 0) return { moves };
  for (const move of moves) noteMoved(dir, move);
  const pushed = git(
    [
      "push",
      "--quiet",
      ...(moves.length > 1 ? ["--atomic"] : []),
      ...moves.map(({ branch, was }) => `--force-with-lease=refs/heads/${branch}:${was}`),
      remote,
      ...moves.map(({ branch, commit }) => `${commit}:refs/heads/${branch}`),
    ],
    { timeout: 300_000 },
  );
  if (pushed.ok) return { moves };
  const names = moves.map((move) => move.branch);
  const tips = remoteTips(remote, names);
  if (tips === undefined) return { refused: noAnswer(remote) };
  // It may have arrived all the same.
  if (moves.every(({ branch, commit }) => tips.get(branch) === commit)) return { moves };
  if (moves.map((move) => putBack(dir, move)).includes(false)) return { refused: notBack(remote) };
  // Somebody pushed to one of them: the next round reads them all anew and says whose.
  if (moves.some(({ branch, was }) => tips.get(branch) !== was)) return { refused: LEFT };
  rounds.notes.push(
    `${remote} did not let the landing move the pull request's branch (${plain(names.join(", "), 200)}), so the forge may not show it as merged`,
  );
  return { moves: [] };
}

/** The number a variable holds, in seconds, as milliseconds. */
export function seconds(env, name, fallback) {
  const text = env[name] ?? "";
  if (text === "") return fallback * 1000;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0)
    throw new Error(`${name} is ${plain(text, 40)}; it is a number of seconds above 0`);
  return value * 1000;
}

/** The whole number, 0 or more, that a variable holds. */
function count(env, name, fallback) {
  const text = env[name] ?? "";
  if (text === "") return fallback;
  if (!/^\d+$/.test(text))
    throw new Error(`${name} is ${plain(text, 40)}; it is a whole number, 0 or more`);
  return Number(text);
}

/** The file in the git folder of a task's worktree that names the base that failed the check. */
const baseFile = (cwd) =>
  join(
    must(["-C", cwd, "rev-parse", "--absolute-git-dir"], "find the task's worktree"),
    "ofs-land-base.json",
  );

/** What the task says while its base fails the check without the change. */
const baseBroken = (at) => ({
  waiting: `landing: ${at.base} at ${at.tip.slice(0, 12)} fails the check too, without this change; trying again later`,
});

/**
 * Whether the commit `head` of the worktree `cwd` met a broken base at `tip` a short while ago.
 * Checking the two again at every look would hold the slot nearly all the time, and a task that
 * mends the base needs it.
 */
function metBrokenBase({ cwd, head }, tip) {
  try {
    const met = JSON.parse(readFileSync(baseFile(cwd), "utf8"));
    return met.head === head && met.tip === tip && Date.now() - met.at < BASE_AGAIN_MS;
  } catch {
    return false;
  }
}

/** Notes it for this change and for those that were to land with it: the same base stops them. */
function noteBrokenBase(at) {
  for (const { cwd, head } of at.chain)
    try {
      writeFileSync(baseFile(cwd), JSON.stringify({ head, tip: at.tip, at: Date.now() }));
    } catch (error) {
      // Another task's worktree can be gone by now.
      if (cwd === ".") throw error;
    }
}

/** What the name of a check says of how many changes it ran on. */
const together = (count) => (count === 1 ? "" : ` of ${count} changes together`);

/** How a check that did not pass ended. */
function ending(ran, bound) {
  if (ran.timedOut) return `did not end within ${bound / 1000} seconds and was stopped`;
  return ran.started ? `failed (exit code ${ran.code})` : "could not be started";
}

/** Whether the command itself ran: one that the shell does not find is a wrong setting. */
const didRun = (ran) => ran.started && (ran.timedOut || !NOT_RUN.includes(ran.code));

/** A change that fails the check. `start` is what an implementer does first when the base moved. */
function broken(at, reason) {
  if (within(at.tip, at.head)) return { outcome: { result: "broken", reason } };
  const start = `${at.base} has moved since this branch last took it in: it is at ${at.tip} now, which is fetched already. The check ran on the two together, so first run "git merge --no-ff --no-commit ${at.tip}" and leave the merge uncommitted, with the fix on top: the runtime commits both. The other changes it brings are ${at.base}'s, not this task's.`;
  return { outcome: { result: "broken", reason, start } };
}

/**
 * Runs one check of a landing in `tree`, unless a signal asked the landing to stop, and notes it
 * under `name` for the outputs.
 */
async function runCheck(at, name, { command, bound, tree, log, options }) {
  const ran = await check(command, tree, bound, log, at.started, options);
  if (stopped) throw new Error("the landing was stopped while its check ran; run ofs retry");
  const how = ran.ok ? "passed" : ending(ran, bound);
  at.rounds.ran.push(`${name} on ${at.base} at ${at.tip.slice(0, 12)} ${how}`);
  return ran;
}

function makeTree(tree, commit) {
  const made = git(["worktree", "add", "--detach", tree, commit]);
  if (!made.ok)
    throw new Error(`git could not make the temporary worktree; run ofs retry${gitSaid(made)}`);
}

/**
 * Puts the worktree of a check to `commit`. What the check installed is there still, as far as git
 * ignores it.
 */
function moveTree(tree, commit) {
  const there = { cwd: tree };
  // Without its `.git` a git command in the folder could reach a repository around it.
  if (
    existsSync(join(tree, ".git")) &&
    git(["checkout", "--quiet", "--force", "--detach", commit], there).ok &&
    git(["clean", "-ffdq"], there).ok
  )
    return;
  dropTree(tree);
  git(["worktree", "prune"]);
  makeTree(tree, commit);
}

/** Ends the look into a failed check from inside it, with what `checkCommit` answers. */
class Ended extends Error {
  constructor(found) {
    super("the look into a failed check ended");
    this.found = found;
  }
}

/** Where a check ran, in words. */
const placeOf = (at) => `on ${at.base} at ${at.tip.slice(0, 12)}`;

/**
 * The answer when the short runs settle nothing. Several changes are halved, or, when some were taken
 * out already, the next landing checks what is left; a change alone goes to a person.
 */
function giveUp({ at, chain, failed, runs }) {
  const { group, paths, command } = at;
  if (chain.length < group.length) {
    rememberFailed(paths.dir, command, group.at(-1).tree);
    return { outcome: { waiting: batchFailed(group.length) } };
  }
  if (group.length > 1) return { failed };
  return {
    outcome: {
      result: "failed",
      reason: `the landing check failed ${placeOf(at)} with this change, and ${runs} runs of LAND_RECHECK did not settle why: up to ${LOOKS} failures are looked into, within the stage's limit. The end of the last output: ${tail(failed.output, 500)}`,
    },
  };
}

/**
 * One run of LAND_RECHECK on `commit`, as `on` says and named `how` in the outputs. The stage's limit
 * holds the first two after a whole check (`checkSettings`); a further one has to fit.
 */
async function quick(look, on, commit, how) {
  const { at, failed } = look;
  const { tree } = at.paths;
  if (look.runs >= 2 && !fits(at, at.recheckBound)) throw new Ended(giveUp(look));
  look.runs += 1;
  if (commit !== look.here) moveTree(tree, commit);
  look.here = commit;
  const log = `${tree}.recheck-${look.runs}.log`;
  const ran = await runCheck(at, `LAND_RECHECK${how}`, {
    command: at.recheck,
    bound: at.recheckBound,
    tree,
    log,
    options: { env: { ...checkEnv(), LAND_RECHECK_OUTPUT: failed.log, LAND_RECHECK_ON: on } },
  });
  if (didRun(ran)) return { ...ran, log };
  const reason = `the landing check failed ${placeOf(at)} with this change, and LAND_RECHECK could not be run${ran.started ? ` (exit code ${ran.code})` : ""}: ${tail(ran.output, 300)}. The end of the check's output: ${tail(failed.output, 400)}`;
  throw new Ended({ outcome: { result: "failed", reason } });
}

/**
 * The first change of the chain with which what failed fails, by halves: the commits build on each
 * other, the base passes and the last, whose run is `ran`, does not.
 */
async function findBreaker(look, ran) {
  const { chain } = look;
  let passes = -1;
  let fails = chain.length - 1;
  while (fails - passes > 1) {
    const middle = Math.floor((passes + fails) / 2);
    const tried = await quick(look, "part", chain[middle].commit, ` with the first ${middle + 1}`);
    if (tried.ok) passes = middle;
    else [fails, ran] = [middle, tried];
  }
  return { nth: fails, ran };
}

/**
 * Takes the change `one` out of the chain and makes the others' commits again. It is blamed only when
 * what failed fails with it alone too: its own landing then finds the verdict. Else it broke
 * together with one before it, and is checked anew once that has landed.
 */
async function takeOut(look, one) {
  const { at } = look;
  const { base, tip, rounds, paths } = at;
  const name = plain(one.task, 80);
  const merged = git(["merge-tree", "--write-tree", "--no-messages", tip, one.head]);
  let why = "only together with one before it, so it is checked again later";
  if (merged.ok) {
    const tree = merged.out.split("\n")[0];
    const alone = must(["commit-tree", tree, "-p", tip, "-m", "alone"], "write a commit");
    const ran = await quick(look, "part", alone, ` with task ${name} alone`);
    if (!ran.ok) {
      why = "and is sent back";
      const reason = `the landing check${together(at.group.length)} failed ${placeOf(at)}, and what failed in it fails again with this change alone, and passes there without it. The end of the output: ${tail(ran.output, 700)}`;
      const moved = String(rounds.moved);
      writeVerdict(paths.dir, one.head, { base, reason, ran: listed(rounds.ran), moved });
    }
  }
  rounds.kept.push(`the change of task ${name} broke the check of the batch, ${why}`);
  const left = look.chain.filter((other) => other !== one);
  rounds.only = left.slice(1).map((other) => other.head);
  look.chain = chainOf(at, at, left[0]);
  // Another change went away as well: what is left gets a whole check.
  if (look.chain.length < left.length) throw new Ended({ outcome: LEFT });
}

/**
 * What a failed check is, by LAND_RECHECK. `first` is the run that failed on the last commit of
 * `at.group`, with its whole output in the file `log`. What failed is run alone on that commit, on
 * the base's tip, and on the commits between them until the change that breaks it is found; that one
 * is taken out. Then the parts that the check had not reached run on what is left. Answers as
 * `checkCommit` does, with the `group` that may land.
 */
async function lookInto(at, first, log) {
  const { group } = at;
  const last = group.at(-1).commit;
  const look = { at, chain: group, here: last, runs: 0, failed: { ...first, log } };
  const flaky = [];
  const out = [];
  // Whether nothing has been run again yet of this failure.
  let fresh = true;
  for (let nth = 0; nth < LOOKS; nth += 1) {
    const { commit } = look.chain.at(-1);
    const again = await (fresh
      ? quick(look, "change", commit, "")
      : quick(look, "part", commit, ` without task ${out.at(-1)}`));
    if (again.ok) {
      // The command's own words for what was flaky; without them the end of the failed run.
      const named = [...again.output.matchAll(/^flaky: (.+)$/gm)].at(-1)?.[1];
      if (fresh) flaky.push(plain(named ?? tail(look.failed.output, 700), 700));
      const rest = await quick(look, "rest", commit, " for the rest");
      if (!rest.ok) {
        look.failed = rest;
        fresh = true;
        continue;
      }
      const how = out.length > 0 ? `without what broke it (task ${out.join(", ")})` : "for what failed in it";
      if (flaky.length > 0)
        at.rounds.kept.push(
          `the landing check failed, and what failed passed when it was run again, so it was flaky: ${flaky.join("; ")}`,
        );
      return { checked: `LAND_CHECK, and LAND_RECHECK ${how}`, group: look.chain };
    }
    const one = look.chain.length === 1;
    if (!one && (again.timedOut || again.code === NOT_ALONE)) return giveUp(look);
    const printed = `The end of the check's output: ${tail(look.failed.output, 370)} The end of the second run's: ${tail(again.output, 370)}`;
    if (again.timedOut)
      return broken(
        at,
        `the landing check failed ${placeOf(at)} with this change, and the run of what failed ${ending(again, at.recheckBound)}. ${printed}`,
      );
    if (fresh && !(await quick(look, "base", at.tip, " without the change")).ok) {
      noteBrokenBase(at);
      return { outcome: baseBroken(at) };
    }
    fresh = false;
    const { nth: found, ran } = await findBreaker(look, again);
    if (found === 0)
      return broken(
        at,
        `the landing check failed twice ${placeOf(at)} with this change, and passes there without it. ${one ? printed : `The end of the output: ${tail(ran.output, 700)}`}`,
      );
    const breaker = look.chain[found];
    out.push(plain(breaker.task, 80));
    await takeOut(look, breaker);
  }
  return giveUp(look);
}

/** What a landing says that gives its slot back because the base moved. */
const movedAway = (base) => ({
  waiting: `landing: ${base} moved while the change was checked, landing again`,
});

/** Whether `ms` more of checks end inside the stage's limit, with room for the fetch and the push. */
const fits = (at, ms) =>
  !(at.limitMs > 0) || Date.now() - at.began + ms + ROOM_MS < at.limitMs;

/** The paths that differ between two commits, both names of a rename; only those in `specs`, if any. */
function changedPaths(from, to, specs = []) {
  const top = must(["rev-parse", "--show-toplevel"], "find the task's worktree");
  const run = git(
    ["diff-tree", "-r", "--name-only", "--no-renames", "-z", from, to, "--", ...specs],
    { cwd: top },
  );
  if (!run.ok)
    throw new Error(`git could not list the files that changed; run ofs retry${gitSaid(run)}`);
  return run.out.split("\0").filter(Boolean);
}

/** The commits of the branches in a combination, in order. */
const headsOf = (group) => group.map((change) => change.head).join(" ");

/**
 * What is new since the full check passed in this run: the paths each side changed as `{ files }`,
 * or `{ why }` the short check may not stand in for the full one, or neither when there is no short
 * check or the full one has not passed.
 */
function sinceFull(at) {
  const { passed, moved } = at.rounds;
  if (at.short === "" || passed === undefined) return {};
  if (passed.heads !== headsOf(at.group) || passed.base !== at.base) {
    const what = at.batch > 1 ? "the combination has other changes" : "the branch has other commits";
    return { why: `${what}, or another base, than when it passed` };
  }
  if (!within(passed.tip, at.tip))
    return { why: `${at.base} no longer holds the tip it passed on` };
  const moves = moved - passed.moved;
  if (moves > at.maxMoves)
    return {
      why: `${at.base} moved ${moves} times since it passed, and LAND_MOVED_MAX_TIMES is ${at.maxMoves}`,
    };
  const range = `${passed.tip}..${at.tip}`;
  const commits = Number(must(["rev-list", "--count", range], "count the new commits"));
  if (commits > at.maxCommits)
    return {
      why: `${at.base} took in ${commits} commits since it passed, and LAND_MOVED_MAX_COMMITS is ${at.maxCommits}`,
    };
  const sides = [
    [passed.tip, at.tip],
    [passed.tip, passed.commit],
  ];
  if (at.fullFiles.length > 0) {
    const [first] = sides.flatMap(([from, to]) => changedPaths(from, to, at.fullFiles));
    if (first !== undefined)
      return { why: `${plain(first, 200)} changed, which LAND_MOVED_FULL_FILES names` };
  }
  const [base, change] = sides.map(([from, to]) => changedPaths(from, to));
  return { files: { base, change } };
}

/**
 * Runs LAND_MOVED_CHECK on `commit`: `{ checked, note }` when it passed, else nothing, and the full
 * check decides. It runs in the worktree of the full check that passed, put to `commit`.
 */
async function shortCheck(at, commit, files) {
  const { tree } = at.paths;
  const { passed, notes } = at.rounds;
  moveTree(tree, commit);
  const log = `${tree}.moved.log`;
  rmSync(log, { force: true });
  const list = `${tree}.moved.json`;
  writeFileSync(list, JSON.stringify(files));
  const ran = await runCheck(at, `LAND_MOVED_CHECK${together(at.group.length)}`, {
    command: at.short,
    bound: at.shortBound,
    tree,
    log,
    options: {
      env: {
        ...checkEnv(),
        LAND_MOVED_FROM: passed.tip,
        LAND_MOVED_TO: at.tip,
        LAND_MOVED_CHANGE: headsOf(at.group),
        LAND_MOVED_FILES: list,
      },
    },
  });
  if (!ran.ok) {
    notes.push(
      `the short check ${ending(ran, at.shortBound)}, so the full one decided: ${tail(ran.output, 300)}`,
    );
    return undefined;
  }
  const from = passed.tip.slice(0, 12);
  return {
    checked: `LAND_CHECK on ${at.base} at ${from}, and LAND_MOVED_CHECK on ${at.base} at ${at.tip.slice(0, 12)} for what it took in since`,
    note: `the short check passed: ${tail(ran.output, REASON_LIMIT - 160) || "it printed nothing"}`,
  };
}

/**
 * Checks `commit`, the one that would land, with the short check where that may stand in for the
 * full one and passes, else with the full check. Answers as `checkCommit` does.
 */
async function checkRound(at, commit) {
  const { rounds } = at;
  const { files, why } = sinceFull(at);
  if (files !== undefined) {
    if (!fits(at, at.shortBound)) return { outcome: movedAway(at.base) };
    const short = await shortCheck(at, commit, files);
    if (short !== undefined) return short;
  }
  if (why !== undefined) rounds.notes.push(`the full check ran again: ${why}`);
  if (at.recheck !== "" && metBrokenBase({ cwd: ".", head: at.head }, at.tip))
    return { outcome: baseBroken(at) };
  if (rounds.again !== undefined) {
    // Not the first full check of this run: a task that mends the base does not wait for it.
    const first = mendFirst(at);
    if (first !== undefined) return { outcome: first };
    if (!fits(at, at.fullMs)) return { outcome: { waiting: rounds.again } };
  }
  removeTree(at.paths);
  const found = await checkCommit(at, commit);
  if (found.checked !== undefined) {
    const { base, tip } = at;
    const group = found.group ?? at.group;
    const passed = { heads: headsOf(group), commit: group.at(-1).commit };
    rounds.passed = { ...passed, base, tip, moved: rounds.moved };
  }
  return found;
}

/**
 * Checks the changes of `at.chain` together: `{ group, checked, note }`, the ones that may land, else
 * the `{ outcome }` of this landing. When they failed together and no short run said which of them
 * breaks what, it goes on with the first half, down to this landing's own change, which is in front.
 * The others land after it, and their landings find in the slot's folder which combinations failed,
 * so none of those is checked again.
 */
async function checkBatch(at) {
  const { rounds, chain, command } = at;
  const { dir } = at.paths;
  let size = chain.length;
  for (;;) {
    while (size > 1 && failedTogether(dir, command, chain[size - 1].tree)) {
      rounds.kept.push(`these ${size} changes together have failed the check, so fewer were tried`);
      size = Math.floor(size / 2);
    }
    const group = chain.slice(0, size);
    const { commit, tree } = group.at(-1);
    const found = await checkRound({ ...at, group }, commit);
    if (found.failed === undefined) return { group, ...found };
    rememberFailed(dir, command, tree);
    rounds.again = batchFailed(size);
    rounds.kept.push(
      `the landing check of ${size} changes together ${ending(found.failed, at.bound)}, so fewer were tried: ${tail(found.failed.output, 300)}`,
    );
    size = Math.floor(size / 2);
  }
}

/**
 * Runs the full check on `commit`, in a new worktree: `{ checked, note }` when it may land, with the
 * `group` when that is fewer changes, else the `{ outcome }` of this landing, or `{ failed }`, the
 * run, when fewer changes have to be checked. The caller removes the worktree.
 */
async function checkCommit(at, commit) {
  const { tree } = at.paths;
  const log = `${tree}.log`;
  makeTree(tree, commit);
  const { command, bound } = at;
  const count = at.group.length;
  const name = `LAND_CHECK${together(count)}`;
  const first = await runCheck(at, name, { command, bound, tree, log });
  const printed = tail(first.output, REASON_LIMIT - 160);
  if (first.ok)
    return {
      checked: "LAND_CHECK",
      note:
        printed === ""
          ? "the landing check passed and printed nothing"
          : `the landing check passed: ${printed}`,
    };
  const looks = at.recheck !== "" && didRun(first) && !first.timedOut;
  if (count > 1 && !looks) return { failed: first };
  const reason = `the landing check ${ending(first, at.bound)} on ${at.base} at ${at.tip.slice(0, 12)} with this change: ${printed}`;
  if (at.recheck === "" || !didRun(first)) return { outcome: { result: "failed", reason } };
  if (first.timedOut) return broken(at, reason);
  try {
    return await lookInto(at, first, log);
  } catch (error) {
    if (error instanceof Ended) return error.found;
    throw error;
  }
}

/** How long a landing that waits is taken to be there after its last look. */
const waitStale = (env) => seconds(env, "LAND_WAIT_STALE_SECONDS", 600);

/** The checks' settings; `misfit` says why they do not fit inside the stage's limit. */
function checkSettings(env) {
  const command = (env.LAND_CHECK ?? "").trim();
  const recheck = (env.LAND_RECHECK ?? "").trim();
  const bound = seconds(env, "LAND_CHECK_TIMEOUT_SECONDS", 1800);
  const recheckBound = seconds(env, "LAND_RECHECK_TIMEOUT_SECONDS", bound / 1000);
  const short = (env.LAND_MOVED_CHECK ?? "").trim();
  const shortBound = seconds(env, "LAND_MOVED_CHECK_TIMEOUT_SECONDS", bound / 1000);
  const longest = Math.max(
    bound,
    recheck === "" ? 0 : recheckBound,
    short === "" ? 0 : shortBound,
  );
  const stale = seconds(env, "LAND_SLOT_STALE_SECONDS", longest / 1000 + 600);
  const limit = Number(env.OFS_STAGE_TIMEOUT_SECONDS);
  // A full check with the two runs of LAND_RECHECK that settle most failures; `quick` counts the others.
  const fullMs = recheck === "" ? bound : bound + 2 * recheckBound;
  const settings = {
    command,
    recheck,
    bound,
    recheckBound,
    stale,
    fullMs,
    limitMs: limit * 1000,
    short,
    shortBound,
    maxMoves: count(env, "LAND_MOVED_MAX_TIMES", 3),
    maxCommits: count(env, "LAND_MOVED_MAX_COMMITS", 20),
    fullFiles: (env.LAND_MOVED_FULL_FILES ?? "").split(/\s+/).filter(Boolean),
    batch: count(env, "LAND_BATCH", 1),
    waitStale: waitStale(env),
  };
  if (settings.batch === 0) throw new Error("LAND_BATCH is 0; it is 1 or more");
  const needed = fullMs / 1000;
  if (command === "" || !(limit > 0) || needed < limit) return settings;
  const checkIs = `LAND_CHECK_TIMEOUT_SECONDS is ${bound / 1000}${env.LAND_CHECK_TIMEOUT_SECONDS ? "" : " (its default)"}`;
  const stageIs = `the landing stage's x-ofs.run.timeoutSeconds is ${limit}, so the stage would be killed in the middle of`;
  const misfit =
    recheck === ""
      ? `nothing was checked: ${checkIs} and ${stageIs} its check. Raise timeoutSeconds above LAND_CHECK_TIMEOUT_SECONDS with room for the fetch and the push (300 more is ample), or lower LAND_CHECK_TIMEOUT_SECONDS`
      : `nothing was checked: ${checkIs}, LAND_RECHECK_TIMEOUT_SECONDS is ${recheckBound / 1000}${env.LAND_RECHECK_TIMEOUT_SECONDS ? "" : " (its default, the check's)"} and ${stageIs} a check. LAND_RECHECK runs at least twice after a failed check: raise timeoutSeconds above ${needed} with room for the fetch and the push (300 more is ample), or lower the two bounds`;
  return { ...settings, misfit };
}

/**
 * A merge driver or a filter of this checkout's own configuration is a program git would start
 * while it merges or checks out, and an agent can write that configuration.
 */
function refuseDrivers() {
  for (const scope of ["--local", "--worktree"])
    if (git(["config", scope, "--name-only", "--get-regexp", DRIVERS]).out !== "")
      throw new Error(
        "this checkout's git configuration sets a merge driver or a filter; a direct landing does not run with one: remove it (git config --local --get-regexp '^(merge|filter)\\.'), then run ofs retry",
      );
}

/** A path that git does not take is a wrong setting, said before anything is checked. */
function refuseBadPaths(specs) {
  if (specs.length === 0) return;
  const listed = git(["ls-files", "--", ...specs]);
  if (!listed.ok)
    throw new Error(
      `LAND_MOVED_FULL_FILES holds a word that git does not take as a pathspec${gitSaid(listed)}`,
    );
}

/** What a round answers when the remote refused its push because the base had moved. */
const MOVED = Symbol("the base moved");
/** What it answers when a change of its batch was cancelled or changed while it was checked. */
const LEFT = Symbol("a change of the batch went away");

/**
 * Pushes the commits of `group`, a chain on `at.tip`, all or none: `{ moved }` when the remote took
 * them, whether the pull request's branch of this landing's own change is at its commit, else
 * `{ refused }`, what to answer. What each branch became is kept first, and in `receipt` what its
 * task is told: a stop right after the push loses neither.
 */
function push(at, group, receipt) {
  const { remote, base, tip } = at;
  const { dir } = at.paths;
  const { commit } = group.at(-1);
  for (const one of group) {
    must(["update-ref", `${LANDED}/${one.head}`, one.commit], "keep the commit");
    writeReceipt(dir, one.head, { ...receipt, commit: one.commit });
  }
  const dropKept = () => {
    for (const one of group) {
      git(["update-ref", "-d", `${LANDED}/${one.head}`]);
      dropReceipt(dir, one.head);
    }
  };
  const { moves, refused } = moveBranches(at, group);
  if (refused !== undefined) {
    dropKept();
    return { refused };
  }
  const landed = () => {
    for (const { head } of moves) forgetMoved(dir, head);
    return { moved: moves.some(({ head }) => head === group[0].head) };
  };
  const pushed = git(["push", "--quiet", remote, `${commit}:refs/heads/${base}`], {
    timeout: 300_000,
  });
  if (pushed.ok) return landed();
  const now = fetchTip(remote, base);
  // It may have landed: what was kept tells the next look, and counts for nothing if it did not. So
  // do the notes of the moved branches: the next landing puts those back then.
  if (now === undefined) return { refused: noAnswer(remote) };
  if (within(commit, now)) return landed();
  dropKept();
  if (moves.map((move) => putBack(dir, move)).includes(false)) return { refused: notBack(remote) };
  if (now !== tip) return { refused: MOVED };
  // The remote's own words, when it sent any: they name the rule. Without them git's.
  const remotes = pushed.err.split("\n").filter((line) => line.startsWith("remote:"));
  const said = plain(remotes.map((line) => line.slice(7)).join(" "), 400);
  const reason = plain(
    `${remote} refused the push to ${base}, which had not moved: ${RULES}. Allow the factory's sign-in to push to ${base}, or set LAND_BY to queue, merge or person.${said ? ` The remote said: ${said}` : gitSaid(pushed).replace("; git", " Git")}`,
    REASON_LIMIT,
  );
  return { refused: { result: "failed", reason } };
}

/** The squash of the branch at `head` as a commit with the files of `tree` on `parent`. */
function squash({ env, pull, tip, head, tree, parent }) {
  const commit = git(["commit-tree", tree, "-p", parent, "-F", "-"], {
    input: message(env, pull, tip, head),
  });
  if (!commit.ok)
    throw new Error(
      `git could not write the commit (is user.name and user.email set for this checkout?); run ofs retry${gitSaid(commit)}`,
    );
  return commit.out;
}

/** The commit an earlier landing made of the branch at `head`, when the base at `tip` holds it. */
function landedAs(head, tip) {
  const kept = git(["rev-parse", "--verify", "--quiet", `${LANDED}/${head}^{commit}`]);
  return kept.ok && within(kept.out, tip) ? kept.out : undefined;
}

/** What tells the command of one landing's check from another's: a batch has one check. */
const commandKey = (command) => createHash("sha256").update(command).digest("hex");

/** What this landing leaves where the slot is while it waits, for the landing that takes it along. */
function asWaiting(env, { task, url, remote, command, mend }) {
  return {
    task,
    head: must(["rev-parse", "--verify", "HEAD^{commit}"], "read the task's branch"),
    cwd: process.cwd(),
    mend,
    url,
    remote,
    command: commandKey(command),
    // What names the commit, as `message` reads it, and the base when it is set.
    env: {
      LAND_BASE: env.LAND_BASE,
      LAND_TITLE: env.LAND_TITLE,
      LAND_BODY: env.LAND_BODY,
      OFS_TASK_BRANCH: env.OFS_TASK_BRANCH,
    },
  };
}

/** The wait of a landing while a task that mends the base waits for the slot, or nothing. */
function mendFirst({ mend, task, paths, waitStale: stale }) {
  if (mend) return undefined;
  const first = waitingLandings(paths.dir, stale).find((one) => one.mend && one.task !== task);
  return first && { waiting: `${MEND_FIRST} (task ${plain(first.task, 80)})` };
}

/** Whether the branch checked out in `cwd` is still at `head`. */
function unchanged({ head, cwd }) {
  const now = git(["-C", cwd, "rev-parse", "--verify", "--quiet", "HEAD^{commit}"]);
  return now.ok && now.out === head;
}

/** Whether a landing that waited is still there, with the same commit on its branch. */
const stillWaits = (change, waiting) =>
  waiting.some((one) => one.task === change.task && one.head === change.head) &&
  unchanged(change);

/**
 * This landing's change and, on top of it, those that wait, in the order they came, up to
 * LAND_BATCH: each with its commit, whose parent is the one before. One that conflicts, adds
 * nothing, has another base or check, may not land now, or has somebody else's commits on its pull
 * request's branch is left out and waits as before. So is one a batch found broken: its task is told.
 */
function chainOf(landing, { base, tip }, own) {
  const chain = [own];
  const { batch, command, mend, task, remote, rounds, recheck } = landing;
  // Without a check there is nothing to say of several changes together.
  if (batch === 1 || command === "" || mend) return chain;
  const waiting = waitingLandings(landing.paths.dir, landing.waitStale);
  for (const one of waiting) {
    if (chain.length === batch) break;
    if (one.task === task || one.mend || one.remote !== remote) continue;
    if (one.command !== commandKey(command) || !stillWaits(one, waiting)) continue;
    if (rounds.only !== undefined && !rounds.only.includes(one.head)) continue;
    if (readVerdict(landing.paths.dir, one.head) !== undefined) continue;
    if (landedAs(one.head, tip) || (recheck !== "" && metBrokenBase(one, tip))) continue;
    if (one.url !== "" && !PULL_URL.test(one.url)) continue;
    const { unread, pull } = readPull(one.url);
    if (unread || (pull && pull.state !== "OPEN")) continue;
    const env = one.env ?? {};
    if ((env.LAND_BASE || pull?.baseRefName || "main") !== base) continue;
    const parent = chain.at(-1);
    const merged = git(["merge-tree", "--write-tree", "--no-messages", parent.commit, one.head]);
    const tree = merged.out.split("\n")[0];
    if (!merged.ok || tree === parent.tree) continue;
    const { head, cwd } = one;
    const { unread: unsaid, theirs, ...held } = pullBranch({ remote, base }, pull, head);
    if (unsaid || theirs) continue;
    const commit = squash({ env, pull, tip, head, tree, parent: parent.commit });
    chain.push({ task: one.task, head, cwd, tree, commit, ...held });
  }
  return chain;
}

/** What `checked` says of a commit that several changes landed with. */
function checkedTogether(checked, group) {
  if (group.length === 1) return checked;
  const tasks = group.map((one) => plain(one.task, 80)).join(", ");
  return `${checked}; it ran on ${group.at(-1).commit}, the last of ${group.length} changes that landed together (tasks ${tasks})`;
}

/** The outcome of a landing whose commit an earlier one, or a batch, put on the base. */
async function landedBefore({ url, remote, read, base, commit, receipt }) {
  const told = receipt?.commit === commit ? receipt : undefined;
  const checks =
    told?.words ??
    "The run of the landing that checked and pushed it was stopped before it said which checks it ran.";
  const { state, headRefName: branch, isCrossRepository: fork } = read.pull ?? {};
  // Whether the landing that pushed it had moved the branch: the forge may not have seen it yet. It
  // counts as moved when the remote does not say, so that the forge is given time to show it.
  const tips = state === "OPEN" && branch && !fork ? remoteTips(remote, [branch]) : new Map();
  const moved = tips === undefined || tips.get(branch) === commit;
  const note = await tellPull({ url, read, commit, base, checks, moved });
  const outcome = { result: "merged", commit, ...(note ? { note } : {}) };
  return told
    ? { ...outcome, checked: told.checked, ran: told.ran, moved: told.moved }
    : outcome;
}

const notFetched = (base, remote) => ({
  waiting: `landing: ${base} could not be fetched from ${remote}, asking again`,
});
const GH_UNREAD = { waiting: "landing: gh could not read the pull request, asking again" };

/**
 * The outcome of a landing whose change a batch of another task landed meanwhile, or an earlier run
 * of its own that was stopped before it said so; else nothing. Asked before the slot, so the task
 * ends at its next look also while others land. The base is fetched only when there is a receipt.
 */
async function landedInBatch({ url, remote, paths }) {
  const head = must(["rev-parse", "--verify", "HEAD^{commit}"], "read the task's branch");
  const receipt = readReceipt(paths.dir, head);
  if (receipt === undefined || receipt.base.startsWith("-")) return undefined;
  const { base, commit } = receipt;
  const tip = fetchTip(remote, base);
  if (tip === undefined || !within(commit, tip)) return undefined;
  // The base holds the commit its branch was moved to, so there is nothing to put back.
  forgetMoved(paths.dir, head);
  const read = readPull(url);
  return read.unread ? GH_UNREAD : landedBefore({ url, remote, read, base, commit, receipt });
}

/**
 * The outcome of a landing whose change the check of another task's batch found broken, on this very
 * commit; else nothing. Read once: the same commit is checked anew when it comes again.
 */
function brokenInBatch({ url, remote, paths }) {
  const head = must(["rev-parse", "--verify", "HEAD^{commit}"], "read the task's branch");
  const verdict = readVerdict(paths.dir, head);
  if (verdict === undefined || verdict.base.startsWith("-")) return undefined;
  const { base, reason, ran, moved } = verdict;
  const { pull, unread } = readPull(url);
  if (unread) return GH_UNREAD;
  // A person merged or closed it meanwhile: the round finds out which.
  if (pull && pull.state !== "OPEN") return undefined;
  const tip = fetchTip(remote, base);
  if (tip === undefined) return notFetched(base, remote);
  dropVerdict(paths.dir, head);
  return { ...broken({ base, tip, head }, reason).outcome, ran, moved };
}

/**
 * One round of a landing, on the base's tip as it is now: the outcome, `{ waiting }`, `MOVED` or
 * `LEFT`. Each round reads the pull request, the branch and the base anew: a person may have merged
 * or closed the one while the other was checked.
 */
async function round(env, landing) {
  const { url, remote, command, paths, slot, rounds, task } = landing;
  const read = readPull(url);
  if (read.unread) return GH_UNREAD;
  const pull = read.pull;
  const head = must(["rev-parse", "--verify", "HEAD^{commit}"], "read the task's branch");
  const byOther = { result: "merged", commit: pull?.mergeCommit?.oid ?? "" };
  // The forge also calls it merged for this landing's own push, or a batch's: a commit is kept then.
  if (
    pull?.state === "MERGED" &&
    !git(["rev-parse", "--verify", "--quiet", `${LANDED}/${head}`]).ok
  )
    return byOther;
  const base = env.LAND_BASE || pull?.baseRefName || "main";
  if (!git(["check-ref-format", "--branch", base]).ok || base.startsWith("-"))
    throw new Error(`LAND_BASE is ${plain(base, 60)}; it is the name of a branch`);
  rounds.base = base;
  if (settleMoved(landing, base)) return notBack(remote);

  const tip = fetchTip(remote, base);
  if (tip === undefined) return notFetched(base, remote);

  // A run after this landing's own push (a stop before the outcome was written): the commit
  // it pushed is kept under the branch's head, and the base holds it.
  const kept = landedAs(head, tip);
  if (kept !== undefined) {
    const receipt = readReceipt(paths.dir, head);
    return landedBefore({ url, remote, read, base, commit: kept, receipt });
  }
  if (pull?.state === "MERGED") return byOther;
  if (pull && pull.state !== "OPEN")
    throw new Error(
      `${url} was closed without being landed; reopen it and run ofs retry, or cancel the task`,
    );

  const merged = git(["merge-tree", "--write-tree", "--no-messages", tip, head]);
  if (merged.status === 1)
    return {
      result: "behind",
      reason: `the task's branch conflicts with ${base} at ${tip}`,
    };
  if (!merged.ok)
    throw new Error(
      `git could not merge ${base} and the task's branch (git 2.38 or newer is needed, and the two must share history); run ofs retry${gitSaid(merged)}`,
    );
  const tree = merged.out.split("\n")[0];
  if (tree === must(["rev-parse", `${tip}^{tree}`], "read the base"))
    return {
      result: "merged",
      commit: tip,
      note: `${base} already holds everything of the task's branch; nothing was pushed`,
    };

  // The delivery checked the branch. That check is the combination's only while the branch
  // holds the base's tip: then the squash is the branch's own tree.
  const current = within(tip, head);
  if (command === "" && !current)
    return {
      result: "behind",
      reason: `${base} moved to ${tip} since the delivery's check and no LAND_CHECK is set, so the delivery takes it in and checks again`,
    };
  // Read before the check: a push that comes while it runs is one the lease refuses.
  const { unread, theirs, ...held } = pullBranch({ remote, base }, pull, head);
  if (unread)
    return {
      waiting: `landing: ${remote} did not say where the pull request's branch is, asking again`,
    };
  if (theirs)
    return {
      result: "behind",
      reason: `somebody pushed to the pull request's branch: on ${remote} ${theirs}, which the task's branch does not hold. Nothing was landed and that push is untouched; take it into the task's branch`,
    };
  const commit = squash({ env, pull, tip, head, tree, parent: tip });
  const own = { task, head, cwd: ".", tree, commit, ...held };

  const started = (pid) => noteCheck(paths, slot, pid);
  const at = { ...landing, base, tip, head, started };
  let group = [own];
  let checked = `the delivery's check: the branch holds ${base} at ${tip}, so the commit is the tree it ran on`;
  if (command !== "") {
    const found = await checkBatch({ ...at, chain: chainOf(landing, at, own) });
    if (found.outcome) return found.outcome;
    ({ group } = found);
    checked = checkedTogether(found.checked, group);
    if (found.note !== undefined) rounds.notes.push(found.note);
    // A further round is about the same changes, less the ones that are gone by now.
    const waiting = waitingLandings(paths.dir, landing.waitStale);
    const others = group.slice(1);
    const there = others.filter((one) => stillWaits(one, waiting));
    rounds.only = there.map((one) => one.head);
    if (there.length < others.length || (others.length > 0 && !unchanged(own))) return LEFT;
  }

  const words = checksInWords(at, checked);
  // Also for a change that lands alone: a stop right after the push must not lose what was checked.
  const ran = listed(rounds.ran);
  const receipt = { base, checked, words, ran, moved: String(rounds.moved) };
  const { refused, moved } = push(at, group, receipt);
  if (refused !== undefined) return refused;
  const note = await tellPull({ url, read, commit, base, checks: words, moved });
  return { result: "merged", commit, checked, ...(note ? { note } : {}) };
}

/**
 * The rounds of a landing that holds the slot: it goes round again for as long as the base moves, or
 * a change of its batch goes away, and the stage's limit has room.
 */
async function goRound(env, landing, said) {
  const { rounds, paths, slot } = landing;
  // Whatever a killed landing left: this process holds the slot, so nothing else uses them.
  removeTree(paths);
  forgetOld();
  forgetOlder(paths.dir, WEEK_SECONDS * 1000);
  let outcome = await round(env, landing);
  while (outcome === MOVED || outcome === LEFT) {
    if (outcome === MOVED) rounds.moved += 1;
    rounds.again = outcome === MOVED ? movedAway(rounds.base).waiting : BATCH_LEFT;
    rounds.notes = [];
    if (!fits(landing, 0)) return { waiting: rounds.again };
    // A landing that goes round is not one that hangs: the slot's age counts from here.
    writeSlot(paths, slot, { at: Date.now() });
    refuseDrivers();
    outcome = await round(env, landing);
  }
  said.push(...rounds.kept, ...rounds.notes);
  if (outcome.waiting !== undefined || rounds.ran.length + rounds.moved === 0) return outcome;
  const ran = rounds.ran.length > 0 ? { ran: listed(rounds.ran) } : {};
  return { ...outcome, ...ran, moved: String(rounds.moved) };
}

/**
 * One landing attempt: the outcome, or `{ waiting }` to run again later. A landing that waits
 * leaves a record where the slot is, when it can be part of a batch or `mend`s the base.
 */
async function attempt(env, said, mend) {
  const began = Date.now();
  const url = env.PULL_REQUEST ?? "";
  if (url !== "" && !PULL_URL.test(url))
    throw new Error(
      "PULL_REQUEST is not a pull request's address; leave it out to land with git alone",
    );
  const { misfit, ...settings } = checkSettings(env);
  const remote = env.LAND_REMOTE || "origin";
  if (misfit) return { result: "failed", reason: misfit };
  const paths = landingPaths();
  if (!/^[\w.-]+$/.test(remote))
    throw new Error(`LAND_REMOTE is ${plain(remote, 60)}; it is the name of a remote`);
  refuseDrivers();
  refuseBadPaths(settings.fullFiles);

  const task = env.OFS_TASK_ID ?? "";
  // What the rounds of this run share: `passed` is where the full check passed last, `notes` are
  // those of the round under way and `kept` those that stay, `only` are the commits a further round
  // may take along, and `again` is what a wait says once a check of this run was not enough.
  const rounds = { moved: 0, ran: [], notes: [], kept: [], passed: undefined, base: "" };
  const landing = { ...settings, url, remote, paths, began, rounds, task, mend };
  const waits = (outcome) => {
    if (mend || settings.batch > 1) noteWaiting(paths.dir, asWaiting(env, landing));
    return outcome;
  };

  const landed = (await landedInBatch(landing)) ?? brokenInBatch(landing);
  if (landed !== undefined) {
    if (landed.waiting === undefined) forgetWaiting(paths.dir, task);
    return landed;
  }
  const first = mendFirst(landing);
  if (first !== undefined) return waits(first);
  // Before the forge is asked anything: a landing that waits its turn costs it no call.
  const slot = takeSlot(paths, settings.stale, task);
  if (slot.own) return { waiting: SLOT_OWN };
  if (!slot.held)
    return waits({ waiting: slot.by ? `${SLOT_HELD} (task ${slot.by})` : SLOT_HELD });
  if (slot.left) said.push(slot.left);
  let outcome;
  try {
    outcome = await goRound(env, { ...landing, slot }, said);
    return outcome;
  } finally {
    try {
      // Before the slot is free: one that has to wait keeps its place in the line, and any other
      // must be in no batch.
      if (outcome?.waiting !== undefined) waits(outcome);
      else forgetWaiting(paths.dir, task);
      removeTree(paths);
    } finally {
      releaseSlot(paths, slot.mine);
    }
  }
}

/** One landing attempt (`attempt`), with what it did on the way in the outcome's `note`. */
export async function land(env, options = {}) {
  const said = [];
  const outcome = await attempt(env, said, options.mend === true);
  if (said.length === 0 || outcome.waiting !== undefined) return outcome;
  return { ...outcome, note: [outcome.note, ...said].filter(Boolean).join("; ") };
}

/**
 * Runs one attempt and writes its outcome where the runtime reads it. With `options.mend` the task
 * repairs the base: it lands alone, and before the landings that wait with it.
 */
export async function main(env = process.env, options = {}) {
  // A stop by signal ends the check and leaves through `finally`; a kill leaves the slot and the
  // worktree to the next landing, which removes both.
  for (const signal of ["SIGINT", "SIGTERM"])
    process.once(signal, () => {
      stopped = true;
      if (running) killTree(running.pid);
      else process.exit(1);
    });
  try {
    if (!env.OFS_OUTPUTS_FILE)
      throw new Error(
        "OFS_OUTPUTS_FILE is not set; run this script as the command of a command stage",
      );
    const outcome = await land(env, options);
    writeFileSync(env.OFS_OUTPUTS_FILE, JSON.stringify(outcome));
    if (outcome.waiting !== undefined) {
      process.stdout.write(`${outcome.waiting}\n`);
      process.exitCode = RETRY;
    }
  } catch (error) {
    process.stderr.write(`direct: ${error.message}\n`);
    process.exitCode = 1;
  }
}

/** The task has ended: its change is in no batch that is pushed from here on. */
function release(env) {
  try {
    forgetWaiting(landingPaths().dir, env.OFS_TASK_ID ?? "");
  } catch (error) {
    process.stderr.write(`direct: ${error.message}\n`);
    process.exitCode = 1;
  }
}

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href) {
  if (process.argv[2] === "release") release(process.env);
  else await main();
}
