// Lands a task's branch on its base branch on the strength of the factory's own check, without
// the forge's checks or its merge queue, and without a forge at all (docs/delivery.md, "Landing
// on the factory's own check"). The command of a command stage that is run again later, with the
// outputs and exit codes of `queue.mjs`:
//
//   0   { "result": "merged", "commit": "<the commit on the base branch>", "checked": "..." }
//       { "result": "behind", "reason": "..." }   take the base in and deliver again
//       { "result": "failed", "reason": "..." }   the check failed, or the remote refused the push
//   75  not there yet: { "waiting": "landing: ..." }; run again later
//   1   anything else, with one sentence on standard error.
//
// One run is one landing attempt: it takes the repository's landing slot, makes the commit that
// would be on the base (the base's tip from the remote plus this branch, squashed), checks it,
// and pushes it with a plain push, which the remote takes only while the base is still the tip
// that was checked. It never forces and never works around a rule of the remote.
//
// Environment: LAND_BASE (the base branch; the pull request's when there is one, else `main`),
// LAND_REMOTE (default `origin`), LAND_CHECK (the command that checks the combination, run by
// this machine's shell in a temporary worktree; empty: the delivery's check counts, and only
// while the branch holds the base's tip), LAND_CHECK_TIMEOUT_SECONDS (default 1800),
// LAND_SLOT_STALE_SECONDS (when a held slot is taken over; default the check's bound plus 600),
// LAND_TITLE and LAND_BODY (the commit's message when there is no pull request to read),
// PULL_REQUEST (optional: its title and body name the commit, and it is closed with a comment
// after the push), and what the runtime sets: OFS_OUTPUTS_FILE, OFS_TASK_ID (whose slot it is)
// and OFS_STAGE_TIMEOUT_SECONDS (the stage's own limit, inside which the check's bound must fit).
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import {
  closeSync,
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
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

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
/** What a remote that refuses a push to an unmoved base is told to a person as. */
export const RULES =
  "its rules do not allow a direct landing (a protected branch, a required pull request or merge queue, a hook, or a sign-in that may not push there)";
/** Where the commit of a landing is kept until it is known to be on the base: `<this>/<head>`. */
const LANDED = "refs/ofs/landed";
/** How much of the check's output is kept while it runs; the reason is cut from its end. */
const TAIL_BYTES = 64 * 1024;
const WEEK_SECONDS = 7 * 24 * 3600;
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

/** What a git command printed, or an error that names the step, never git's own words. */
function must(args, what) {
  const run = git(args);
  if (!run.ok) throw new Error(`git could not ${what}; run ofs retry`);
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
  // (`null` when that cannot be read), without which no later landing ends it.
  writeSlot(paths, slot, { check: pid });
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
  for (const name of names) {
    if (!name.startsWith(basename(paths.trees))) continue;
    const tree = join(dirname(paths.trees), name);
    git(["worktree", "remove", "--force", tree]);
    try {
      rmSync(tree, { recursive: true, force: true, maxRetries: 3 });
    } catch {
      // Held: this landing's own worktree has another name.
    }
  }
  git(["worktree", "prune"]);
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
 * Windows the two pipes are read, so there the end can be the end of either.
 */
export function check(command, cwd, timeoutMs, log, started) {
  return new Promise((done) => {
    let timedOut = false;
    // Not on Windows: started in a group of its own there, the check's output reached neither
    // a file nor a pipe, so it runs as a plain child and its two pipes are read. When this
    // script is killed, Windows ends the check's shell with it and what the shell started is
    // left with no parent: a later landing cannot find it and says so.
    const own = process.platform !== "win32";
    const out = own ? openSync(log, "a+") : undefined;
    let piped = "";
    const child = spawn(command, {
      cwd,
      env: checkEnv(),
      shell: true,
      // A process group of its own, so the check can be stopped at its bound with what it
      // started.
      detached: own,
      stdio: own ? ["ignore", out, out] : ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });
    running = child;
    if (child.pid !== undefined) started(child.pid);
    for (const stream of [child.stdout, child.stderr])
      stream?.on("data", (chunk) => {
        piped = (piped + chunk.toString("utf8")).slice(-TAIL_BYTES);
      });
    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child.pid);
    }, timeoutMs);
    let ended = false;
    const end = (code, began) => {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      running = undefined;
      let output = piped;
      if (out !== undefined) {
        output = lastOf(out);
        closeSync(out);
        try {
          rmSync(log, { force: true, maxRetries: 3 });
        } catch {
          // Still held by something the check started: a later landing removes it.
        }
      }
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
    ["pr", "view", url, "--json", "number,title,body,state,baseRefName,mergeCommit"],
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

/** Closes the pull request with a comment that names the commit. A failure is only said. */
function closePull(url, read, commit, base) {
  if (url === "") return undefined;
  if (!read.pull) return `the pull request was left open: ${read.why}`;
  if (read.pull.state !== "OPEN") return undefined;
  const run = spawnSync(
    "gh",
    [
      "pr",
      "close",
      url,
      "--comment",
      `Landed on ${base} as ${commit}, a squash of this branch that the factory's own check passed on. It was pushed directly, so the forge shows this pull request as closed and not as merged.`,
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
  return run.status === 0
    ? undefined
    : "the pull request was left open: gh could not close it";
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

/** One landing attempt: the outcome, or `{ waiting }` to run again later. */
async function attempt(env, said) {
  const url = env.PULL_REQUEST ?? "";
  if (url !== "" && !/^https:\/\/[^/\s]+\/[^/\s]+\/[^/\s]+\/pull\/\d+$/.test(url))
    throw new Error(
      "PULL_REQUEST is not a pull request's address; leave it out to land with git alone",
    );
  const command = (env.LAND_CHECK ?? "").trim();
  const bound = seconds(env, "LAND_CHECK_TIMEOUT_SECONDS", 1800);
  const stale = seconds(env, "LAND_SLOT_STALE_SECONDS", bound / 1000 + 600);
  const remote = env.LAND_REMOTE || "origin";
  const limit = Number(env.OFS_STAGE_TIMEOUT_SECONDS);
  if (command !== "" && limit > 0 && bound >= limit * 1000)
    return {
      result: "failed",
      reason: `nothing was checked: LAND_CHECK_TIMEOUT_SECONDS is ${bound / 1000}${env.LAND_CHECK_TIMEOUT_SECONDS ? "" : " (its default)"} and the landing stage's x-ofs.run.timeoutSeconds is ${limit}, so the stage would be killed in the middle of its check. Raise timeoutSeconds above LAND_CHECK_TIMEOUT_SECONDS with room for the fetch and the push (300 more is ample), or lower LAND_CHECK_TIMEOUT_SECONDS`,
    };
  const paths = landingPaths();
  if (!/^[\w.-]+$/.test(remote))
    throw new Error(`LAND_REMOTE is ${plain(remote, 60)}; it is the name of a remote`);

  // A merge driver or a filter of this checkout's own configuration is a program git would
  // start while it merges or checks out, and an agent can write that configuration.
  for (const scope of ["--local", "--worktree"])
    if (git(["config", scope, "--name-only", "--get-regexp", DRIVERS]).out !== "")
      throw new Error(
        "this checkout's git configuration sets a merge driver or a filter; a direct landing does not run with one: remove it (git config --local --get-regexp '^(merge|filter)\\.'), then run ofs retry",
      );

  // Before the forge is asked anything: a landing that waits its turn costs it no call.
  const slot = takeSlot(paths, stale, env.OFS_TASK_ID ?? "");
  if (slot.own) return { waiting: SLOT_OWN };
  if (!slot.held)
    return { waiting: slot.by ? `${SLOT_HELD} (task ${slot.by})` : SLOT_HELD };
  if (slot.left) said.push(slot.left);
  try {
    const read = readPull(url);
    if (read.unread)
      return { waiting: "landing: gh could not read the pull request, asking again" };
    const pull = read.pull;
    if (pull?.state === "MERGED")
      return { result: "merged", commit: pull.mergeCommit?.oid ?? "" };
    const base = env.LAND_BASE || pull?.baseRefName || "main";
    if (!git(["check-ref-format", "--branch", base]).ok || base.startsWith("-"))
      throw new Error(`LAND_BASE is ${plain(base, 60)}; it is the name of a branch`);

    // Whatever a killed landing left: this process holds the slot, so nothing else uses them.
    removeTree(paths);
    forgetOld();

    const head = must(["rev-parse", "--verify", "HEAD^{commit}"], "read the task's branch");
    const tip = fetchTip(remote, base);
    if (tip === undefined)
      return { waiting: `landing: ${base} could not be fetched from ${remote}, asking again` };

    // A run after this landing's own push (a stop before the outcome was written): the commit
    // it pushed is kept under the branch's head, and the base holds it.
    const kept = git(["rev-parse", "--verify", "--quiet", `${LANDED}/${head}^{commit}`]);
    if (kept.ok && within(kept.out, tip)) {
      const note = closePull(url, read, kept.out, base);
      return { result: "merged", commit: kept.out, ...(note ? { note } : {}) };
    }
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
        `git could not merge ${base} and the task's branch (git 2.38 or newer is needed, and the two must share history); run ofs retry`,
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
    const commit = git(["commit-tree", tree, "-p", tip, "-F", "-"], {
      input: message(env, pull, tip, head),
    });
    if (!commit.ok)
      throw new Error(
        "git could not write the commit (is user.name and user.email set for this checkout?); run ofs retry",
      );

    let checked = `the delivery's check: the branch holds ${base} at ${tip}, so the commit is the tree it ran on`;
    let printed;
    if (command !== "") {
      try {
        if (!git(["worktree", "add", "--detach", paths.tree, commit.out]).ok)
          throw new Error(
            "git could not make the temporary worktree; run ofs retry",
          );
        const ran = await check(command, paths.tree, bound, `${paths.tree}.log`, (pid) =>
          noteCheck(paths, slot, pid),
        );
        if (stopped)
          throw new Error("the landing was stopped while its check ran; run ofs retry");
        printed = tail(ran.output, REASON_LIMIT - 160);
        if (!ran.ok) {
          const how = ran.timedOut
            ? `did not end within ${bound / 1000} seconds and was stopped`
            : ran.started
              ? `failed (exit code ${ran.code})`
              : "could not be started";
          return {
            result: "failed",
            reason: `the landing check ${how} on ${base} at ${tip.slice(0, 12)} with this change: ${printed}`,
          };
        }
      } finally {
        removeTree(paths);
      }
      checked = "LAND_CHECK";
    }
    // Said with an outcome only: a landing that has to go round again checks again.
    if (printed !== undefined)
      said.push(
        printed === ""
          ? "the landing check passed and printed nothing"
          : `the landing check passed: ${printed}`,
      );

    must(["update-ref", `${LANDED}/${head}`, commit.out], "keep the commit");
    const push = git(["push", "--quiet", remote, `${commit.out}:refs/heads/${base}`], {
      timeout: 300_000,
    });
    if (!push.ok) {
      git(["update-ref", "-d", `${LANDED}/${head}`]);
      const now = fetchTip(remote, base);
      if (now === undefined)
        return { waiting: `landing: ${remote} did not take the push or answer, asking again` };
      if (now !== tip)
        return { waiting: `landing: ${base} moved while the change was checked, landing again` };
      // The remote's own words, when it sent any: they name the rule. Never git's, which can
      // quote the remote's address.
      const said = push.err
        .split("\n")
        .filter((line) => line.startsWith("remote:"))
        .map((line) => line.slice(7))
        .join(" ");
      return {
        result: "failed",
        reason: plain(
          `${remote} refused the push to ${base}, which had not moved: ${RULES}. Allow the factory's sign-in to push to ${base}, or set LAND_BY to queue, merge or person.${said ? ` The remote said: ${plain(said, 400)}` : ""}`,
          REASON_LIMIT,
        ),
      };
    }
    const note = closePull(url, read, commit.out, base);
    return { result: "merged", commit: commit.out, checked, ...(note ? { note } : {}) };
  } finally {
    releaseSlot(paths, slot.mine);
  }
}

/** One landing attempt: the outcome, or `{ waiting }` to run again later. */
export async function land(env) {
  const said = [];
  const outcome = await attempt(env, said);
  if (said.length === 0 || outcome.waiting !== undefined) return outcome;
  return { ...outcome, note: [outcome.note, ...said].filter(Boolean).join("; ") };
}

/** Runs one attempt and writes its outcome where the runtime reads it. */
export async function main(env = process.env) {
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
    const outcome = await land(env);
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

const script = process.argv[1];
if (script && import.meta.url === pathToFileURL(realpathSync(script)).href)
  await main();
