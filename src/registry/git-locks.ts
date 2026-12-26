/**
 * Lock files of git that a killed process left behind (619 to 622).
 *
 * git makes `<file>.lock` before it writes `<file>` and removes or renames it at the end. A git
 * that is killed cannot, and every later command that needs the lock fails until somebody removes
 * it. The runtime removes one only when it can tell that no live git holds it:
 *
 * - the file is this user's, and has not changed for a while, and
 * - no process has it open, and
 * - no `git` runs that could have made it. git may close the file and still hold the lock, as
 *   `git commit -a` does while its editor is open, so an open file alone says too little.
 *
 * The index lock of the task's own worktree can only be held by a git that works there. Every
 * other lock (`HEAD.lock`, a branch's, `config.lock`, `packed-refs.lock`) can be held from any
 * worktree of the repository, by another task or a person. So for those a `git` anywhere in the
 * repository counts, and so does one in a folder that is in no known repository, and the file
 * must have been quiet for longer.
 *
 * Otherwise the command waits, and after `LockTimes.waitMs` its step ends with `LockHeldError`.
 */
import { existsSync, lstatSync, rmSync, type Stats } from "node:fs";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { LockHeldError } from "../exec/errors.js";
import { telemetry } from "../telemetry/telemetry.js";
import { gitDirOf } from "./git-files.js";
import { holdersOf, type GitProcess } from "./git-holders.js";
import type {
  LockAsk,
  LockRemovedPayload,
  LockTimes,
} from "./git-lock-types.js";
import { commonDirOf, realPath } from "./git.js";

export const LOCK_TIMES: LockTimes = {
  pollMs: 250,
  ownQuietMs: 3000,
  sharedQuietMs: 30_000,
  waitMs: 120_000,
};

/** Where the commands run whose locks are looked at. */
export interface LockPlace {
  /** The top of the work tree git runs in. */
  dir: string;
  /** Whether it is the task's own worktree, and not the checkout it shares with others. */
  own: boolean;
}

/** The files git locks this way, by their path from the repository's git directory. */
const KNOWN =
  /^(?:worktrees\/[^/]+\/)?(?:index|config|config\.worktree|packed-refs|shallow|[A-Z_]+|refs\/.+)\.lock$/;

/** The lock file git's error names as held, when it names one. */
function lockIn(dir: string, stderr: string): string | undefined {
  const made = /Unable to create '(.+\.lock)': File exists/.exec(stderr)?.[1];
  if (made !== undefined) return resolve(dir, made);
  const config = /could not lock config file (.+): File exists/.exec(stderr);
  return config?.[1] === undefined
    ? undefined
    : resolve(dir, `${config[1]}.lock`);
}

/** A lock, with the folders in which a git that could hold it works. */
interface Lock {
  file: string;
  rule: "own" | "shared";
  /** The worktree and its git directory: where a holder of an `own` lock works. */
  near: string[];
  /** The git directory every worktree shares. */
  commonDir: string | undefined;
}

function lockAt({ dir, own }: LockPlace, path: string): Lock {
  const file = join(realPath(dirname(path)), basename(path));
  const top = realPath(dir);
  const named = gitDirOf(join(top, ".git"));
  const gitDir = named === undefined ? undefined : realPath(named);
  const index = gitDir !== undefined && file === join(gitDir, "index.lock");
  return {
    file,
    rule: own && index ? "own" : "shared",
    near: gitDir === undefined ? [top] : [top, gitDir],
    commonDir: commonDirOf(dir),
  };
}

const inside = (path: string, folder: string): boolean =>
  path === folder || path.startsWith(folder + sep);

/** The folder a git works in; undefined when it is not shown or no longer there. */
const folderOf = ({ cwd }: GitProcess): string | undefined =>
  cwd !== undefined && existsSync(cwd) ? cwd : undefined;

/** Whether a running git may be the one that holds the lock. */
function mayHold(lock: Lock, one: GitProcess): boolean {
  const cwd = folderOf(one);
  if (cwd === undefined) return true;
  const at = realPath(cwd);
  if (lock.rule === "own") return lock.near.some((dir) => inside(at, dir));
  const common = commonDirOf(at);
  return common === undefined || common === lock.commonDir;
}

/** What a running process that may hold a lock means for it. */
interface Held {
  why: string;
  /**
   * Nothing keeps the lock but a git whose folder is not known. On Linux a git that is ending has
   * lost its folder already, so the next look may not find it any more.
   */
  unplaced: boolean;
}

/** What a look at a lock found: it is gone, it is dead, or why it cannot be told to be. */
type Verdict =
  | { state: "gone" }
  | { state: "dead"; seen: Stats; removed: LockRemovedPayload }
  | ({ state: "kept"; ageMs: number } & Held);

const statOf = (file: string): Stats | undefined =>
  lstatSync(file, { throwIfNoEntry: false });

export const ageOf = (seen: Stats): number =>
  Math.max(0, Math.round(Date.now() - seen.mtimeMs));

const seconds = (ms: number): string => `${Math.round(ms / 1000)} s`;

/** Whether the file is still the very one that was looked at. */
function unchanged(file: string, seen: Stats): boolean {
  const now = statOf(file);
  return (
    now !== undefined &&
    now.ino === seen.ino &&
    now.size === seen.size &&
    now.mtimeMs === seen.mtimeMs &&
    now.ctimeMs === seen.ctimeMs
  );
}

/** Why the file is none the runtime may remove, whatever runs. */
function foreign({ commonDir, file }: Lock, seen: Stats): string | undefined {
  const path = commonDir && relative(commonDir, file).split(sep).join("/");
  if (path === undefined || !KNOWN.test(path) || !seen.isFile())
    return "it is not a lock file the runtime knows in this repository";
  const user = process.geteuid?.();
  return user !== undefined && seen.uid !== user
    ? "it belongs to another user"
    : undefined;
}

const UNSEEN: Held = {
  why: "this system does not show the runtime who holds it",
  unplaced: false,
};

/** Why a running process may hold the lock, or undefined when none does. */
export async function heldBy(
  lock: Lock,
  ask: LockAsk,
): Promise<Held | undefined> {
  const holders = ask.holders ?? holdersOf();
  const gits = await holders.gits();
  if (gits === undefined) return UNSEEN;
  const holding = gits.filter((one) => mayHold(lock, one));
  if (holding.length > 0) {
    const why = `a git command that may hold it still runs (process ${holding.map(({ pid }) => pid).join(", ")})`;
    const unplaced =
      holding.every((one) => folderOf(one) === undefined) &&
      (await holders.openers(lock.file))?.length === 0;
    return { why, unplaced };
  }
  const openers = await holders.openers(lock.file);
  if (openers === undefined) return UNSEEN;
  return openers.length > 0
    ? { why: `a process has it open (${openers.join(", ")})`, unplaced: false }
    : undefined;
}

/** One look at a lock. */
async function judge(
  lock: Lock,
  ask: LockAsk,
  times: LockTimes,
): Promise<Verdict> {
  const { file, rule } = lock;
  const seen = statOf(file);
  if (seen === undefined) return { state: "gone" };
  const ageMs = ageOf(seen);
  const kept = (why: string): Verdict => ({
    state: "kept",
    ageMs,
    why,
    unplaced: false,
  });
  const never = foreign(lock, seen);
  if (never !== undefined) return kept(never);
  const quiet = rule === "own" ? times.ownQuietMs : times.sharedQuietMs;
  if (ageMs < quiet)
    return kept(
      `it is only removed when it has not changed for ${seconds(quiet)}`,
    );
  const held = await heldBy(lock, ask);
  if (held !== undefined) return { state: "kept", ageMs, ...held };
  const where = rule === "own" ? "the task's worktree" : "the repository";
  const reason = `no git command runs in ${where}, no process has the file open, and it had not changed for ${seconds(ageMs)}`;
  return { state: "dead", seen, removed: { file, rule, ageMs, reason } };
}

/**
 * Removes a dead lock, once its event is in the log; false when it changed since the look. A lock
 * a live git took since is another file, or has other times.
 */
function remove(
  { seen, removed }: { seen: Stats; removed: LockRemovedPayload },
  ask: LockAsk,
): boolean {
  if (!unchanged(removed.file, seen)) return false;
  ask.removing(removed);
  if (!unchanged(removed.file, seen)) return false;
  try {
    rmSync(removed.file, { force: true });
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new LockHeldError(
      `git is locked by ${removed.file}, last changed ${seconds(removed.ageMs)} ago. The git command that made it is gone, and the runtime could not remove the file: ${why}. Delete it, then run the task again with: ofs retry <task>`,
      { cause: error },
    );
  }
  return true;
}

/** The time between two looks. Throws when the run is stopped. */
async function pause({ signal }: LockAsk, times: LockTimes): Promise<void> {
  signal?.throwIfAborted();
  await sleep(times.pollMs, undefined, signal ? { signal } : {});
}

/** How one wait goes: what the run gave, the times, and when the wait ends. */
interface Wait {
  ask: LockAsk;
  times: LockTimes;
  until: number;
}

/** Waits until the lock is gone, or is dead and removed. Throws once `until` has passed. */
async function free(
  place: LockPlace,
  path: string,
  { ask, times, until }: Wait,
): Promise<void> {
  const lock = lockAt(place, path);
  for (;;) {
    const found = await judge(lock, ask, times);
    if (found.state === "gone") return;
    if (found.state === "dead" && remove(found, ask)) return;
    if (found.state === "kept" && performance.now() >= until)
      throw new LockHeldError(
        `git is locked by ${lock.file}, last changed ${seconds(found.ageMs)} ago. The runtime waited ${seconds(times.waitMs)} and did not remove it: ${found.why}. When no git command works in ${place.dir} any more, delete that file if it is still there, then run the task again with: ofs retry <task>`,
      );
    await pause(ask, times);
  }
}

/** What the attempt of a git command gives back. */
interface Attempt {
  code: number | null;
  stderr: string;
}

/**
 * Runs `attempt`, and again each time a lock stopped it, once that lock is free. So an attempt
 * must be safe to repeat after git refused it for a lock. Without an `ask` it runs once. git's
 * messages have to be untranslated (`UNTRANSLATED`). A failure that names no lock is given back
 * as it is.
 */
export async function throughLocks<T extends Attempt>(
  place: LockPlace,
  ask: LockAsk | undefined,
  attempt: () => Promise<T>,
): Promise<T> {
  const times = { ...LOCK_TIMES, ...ask?.times };
  let until: number | undefined;
  for (;;) {
    const result = await attempt();
    if (result.code === 0 || ask === undefined) return result;
    const path = lockIn(place.dir, result.stderr);
    if (path === undefined) return result;
    // Locks that come and go: the command had its time.
    if (until !== undefined && performance.now() >= until) {
      const seen = statOf(path);
      const last = seen
        ? `last changed ${seconds(ageOf(seen))} ago`
        : "which is gone again";
      throw new LockHeldError(
        `git kept meeting locks for ${seconds(times.waitMs)}, the last one ${path}, ${last}. See which git commands keep working in ${place.dir}, and once they have ended, run the task again with: ofs retry <task>`,
      );
    }
    until ??= performance.now() + times.waitMs;
    const wait = { ask, times, until };
    await telemetry.span("lock.wait", {}, () => free(place, path, wait));
  }
}

/** The locks in the worktree's own git directory that stop the runtime's commands there. */
function ownLocks(dir: string): string[] {
  const gitDir = gitDirOf(join(dir, ".git"));
  if (gitDir === undefined) return [];
  return ["index.lock", "HEAD.lock"]
    .map((name) => join(gitDir, name))
    .filter((file) => existsSync(file));
}

/** Waits until neither the index nor the HEAD of the task's worktree is locked. */
export async function freeWorktree(dir: string, ask: LockAsk): Promise<void> {
  const times = { ...LOCK_TIMES, ...ask.times };
  const until = performance.now() + times.waitMs;
  for (const path of ownLocks(dir))
    await telemetry.span("lock.wait", {}, () =>
      free({ dir, own: true }, path, { ask, times, until }),
    );
}

/** How often `clearDead` looks again, for all locks together: with `pollMs`, about a second. */
const LOOKS_AGAIN = 4;

/**
 * Removes the dead locks of the task's worktree before the task goes on, so that its agent does
 * not meet them either. One look at each, and a few more only while nothing but a git whose
 * folder is not known keeps it (859). A lock that is not known to be dead then stays,
 * and the command of the runtime that needs it waits.
 */
export async function clearDead(dir: string, ask: LockAsk): Promise<void> {
  const times = { ...LOCK_TIMES, ...ask.times };
  let again = LOOKS_AGAIN;
  for (const path of ownLocks(dir)) {
    const lock = lockAt({ dir, own: true }, path);
    let found = await judge(lock, ask, times);
    while (found.state === "kept" && found.unplaced && again > 0) {
      again -= 1;
      await pause(ask, times);
      found = await judge(lock, ask, times);
    }
    if (found.state === "dead") remove(found, ask);
  }
}
