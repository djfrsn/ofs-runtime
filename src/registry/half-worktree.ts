/**
 * A task's worktree whose `git worktree add` was killed (D-dead-lock-4, D-dead-lock-5).
 *
 * git marks its folder under `.git/worktrees/` as `initializing`, makes the worktree's folder,
 * writes where it is, and then its `.git` file, its HEAD, its files and its index. Killed before
 * the files, it leaves a folder that is empty or holds only `.git`: often no worktree yet, and
 * `git worktree add` refuses to make it again. Nobody can have worked there, so it is made again.
 * One with files in it is finished instead (`mendWorktree`).
 */
import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { LockHeldError } from "../exec/errors.js";
import { gitDirOf } from "./git-files.js";
import type { LockAsk } from "./git-lock-types.js";
import {
  ageOf,
  clearDead,
  heldBy,
  LOCK_TIMES,
  throughLocks,
} from "./git-locks.js";
import { commonDirOf, git, realPath, UNTRANSLATED } from "./git.js";

/** The mark `git worktree add` keeps in a worktree's git directory until it is done. */
function unfinishedMark(gitDir: string): string | undefined {
  const mark = join(gitDir, "locked");
  if (!existsSync(mark)) return undefined;
  return readFileSync(mark, "utf8").trim() === "initializing"
    ? mark
    : undefined;
}

/** The folder is not there, is empty, or holds only the `.git` file of a worktree. */
function holdsNoFiles(path: string): boolean {
  const seen = lstatSync(path, { throwIfNoEntry: false });
  if (seen === undefined) return true;
  if (!seen.isDirectory()) return false;
  const names = readdirSync(path);
  return (
    names.length === 0 ||
    (names.length === 1 &&
      names[0] === ".git" &&
      lstatSync(join(path, ".git")).isFile())
  );
}

/** The git directory of an unfinished `git worktree add` of `path`, by what git wrote in it. */
function unfinishedAdd(commonDir: string, path: string): string | undefined {
  const all = join(commonDir, "worktrees");
  if (!existsSync(all)) return undefined;
  const dotGit = join(realPath(dirname(path)), basename(path), ".git");
  return readdirSync(all)
    .map((name) => join(all, name))
    .find((gitDir) => {
      const named = join(gitDir, "gitdir");
      return (
        existsSync(named) &&
        resolve(gitDir, readFileSync(named, "utf8").trim()) === dotGit &&
        unfinishedMark(gitDir) !== undefined &&
        !existsSync(join(gitDir, "index"))
      );
    });
}

/** Waits until no running git can be the one that is making the worktree. */
async function untilDead(
  { path, gitDir, commonDir }: Record<"path" | "gitDir" | "commonDir", string>,
  ask: LockAsk,
): Promise<void> {
  const { signal } = ask;
  const times = { ...LOCK_TIMES, ...ask.times };
  const until = performance.now() + times.waitMs;
  const file = join(gitDir, "locked");
  for (;;) {
    const held = await heldBy(
      { file, rule: "shared", near: [], commonDir },
      ask,
    );
    if (held === undefined) return;
    if (performance.now() >= until)
      throw new LockHeldError(
        `the git worktree add that makes ${path} is not done, and the runtime waited ${Math.round(times.waitMs / 1000)} s and did not start it again: ${held.why}. When no git command works in the repository any more, delete ${path} and ${gitDir}, then run the task again with: ofs retry <task>`,
      );
    signal?.throwIfAborted();
    await sleep(times.pollMs, undefined, signal ? { signal } : {});
  }
}

/**
 * Whether the worktree at `path` is to be made (again) with `--force` twice, which passes over the
 * mark of the killed command. The `.git` file goes here, since git takes only an empty folder;
 * the old git directory is left to git, so a stop in between is taken up again by the next run.
 */
export async function restartAdd(
  checkout: string,
  path: string,
  ask: LockAsk,
): Promise<boolean> {
  const commonDir = commonDirOf(checkout);
  if (commonDir === undefined || !holdsNoFiles(path)) return false;
  const gitDir = unfinishedAdd(commonDir, path);
  // Killed before it wrote where the worktree is: git takes the empty folder as it is.
  if (gitDir === undefined)
    return existsSync(path) && readdirSync(path).length === 0;
  await untilDead({ path, gitDir, commonDir }, ask);
  // A git that was still alive may have finished, or have written files, meanwhile.
  if (!holdsNoFiles(path) || unfinishedAdd(commonDir, path) !== gitDir)
    return false;
  const file = join(gitDir, "locked");
  const ageMs = ageOf(lstatSync(file));
  const reason =
    "the git worktree add that made this worktree was killed before it wrote any file, and the runtime makes the worktree again";
  ask.removing({ file, rule: "unfinished", ageMs, reason });
  rmSync(join(path, ".git"), { force: true });
  return true;
}

/**
 * Ends a `git worktree add` that was killed. git writes the files of a new worktree first and its
 * index last: without an index every file counts as deleted, and the next commit would delete
 * them. No agent has worked in such a worktree, so its files are written again, as `add` does it,
 * once no git can still be making it. With an index only the mark is left over. The mark goes
 * last, so a stop on the way is taken up again by the next run.
 */
async function finishAdd(dir: string, ask: LockAsk): Promise<void> {
  const gitDir = gitDirOf(join(dir, ".git"));
  const commonDir = commonDirOf(dir);
  if (!gitDir || !commonDir || !unfinishedMark(gitDir)) return;
  const index = join(gitDir, "index");
  if (!existsSync(index))
    await untilDead({ path: dir, gitDir, commonDir }, ask);
  // An `add` that was still alive has written its index and removed its mark itself.
  const file = unfinishedMark(gitDir);
  if (file === undefined) return;
  if (!existsSync(index)) {
    const args = ["-c", "core.hooksPath=/dev/null", "reset", "-q", "--hard"];
    const written = await throughLocks({ dir, own: true }, ask, () =>
      git(dir, args, undefined, UNTRANSLATED),
    );
    if (written.code !== 0)
      throw new Error(
        `the git command that made the worktree ${dir} was killed before it was done, and git could not finish it: ${written.stderr.trim()}`,
      );
  }
  const seen = lstatSync(file, { throwIfNoEntry: false });
  if (seen === undefined) return;
  const reason =
    "the git worktree add that made this worktree was killed before it was done, and the runtime finished its work";
  ask.removing({ file, rule: "unfinished", ageMs: ageOf(seen), reason });
  rmSync(file, { force: true });
}

/** Mends what a killed git left in the worktree of a task that goes on. */
export async function mendWorktree(dir: string, ask: LockAsk): Promise<void> {
  await finishAdd(dir, ask);
  await clearDead(dir, ask);
}
