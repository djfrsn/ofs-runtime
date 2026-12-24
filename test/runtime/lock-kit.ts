/**
 * Real git commands that hold a lock, for the tests of `src/registry/git-locks.ts`: a
 * `git commit -a` whose editor is open has written and closed `index.lock` and still holds it.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect } from "vitest";
import type { Holders } from "../../src/registry/git-holders.js";
import type {
  LockAsk,
  LockRemovedPayload,
  LockTimes,
} from "../../src/registry/git-lock-types.js";
import { closeBeforeRemoval, gitIn } from "./helpers.js";

/** Whether this system shows the runtime who holds a file (`git-holders.ts`). */
export const SHOWS_HOLDERS =
  process.platform === "darwin" || process.platform === "linux";

/** Where git keeps the index lock of the worktree at `dir`. */
export function indexLock(dir: string): string {
  return join(gitIn(dir, "rev-parse", "--absolute-git-dir"), "index.lock");
}

/** An empty lock file, last changed `ageMs` ago. */
export function leaveLock(file: string, ageMs = 0): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, "");
  age(file, ageMs);
  return file;
}

/** Makes a file look as if it had last changed `ageMs` ago. */
export function age(file: string, ageMs: number): void {
  const then = new Date(Date.now() - ageMs);
  utimesSync(file, then, then);
}

interface HeldIndex {
  pid: number;
  /** Lets the command end: it makes its commit and gives the lock back. */
  release: () => Promise<void>;
  /** Kills the command and its editor, as when a machine stops: the lock stays. */
  kill: () => Promise<void>;
}

/** Starts a `git commit -a` in `dir` that holds the index lock; `scratch` is a folder of the test. */
export async function holdIndex(
  dir: string,
  scratch: string,
): Promise<HeldIndex> {
  const go = join(scratch, "go");
  const editor = join(scratch, "editor.sh");
  writeFileSync(
    editor,
    `while [ ! -e '${go}' ]; do sleep 0.05; done\necho 'by hand' > "$1"\n`,
  );
  const args = ["-c", "user.name=p", "-c", "user.email=p@example.invalid"];
  const child = spawn(
    "git",
    [...args, "commit", "-q", "-a", "--allow-empty", "--no-verify"],
    {
      cwd: dir,
      env: { ...process.env, GIT_EDITOR: `sh '${editor}'` },
      stdio: "ignore",
      detached: true,
    },
  );
  const ended = new Promise<void>((done) => child.on("close", () => done()));
  const { pid } = child;
  if (pid === undefined) throw new Error("git did not start");
  const kill = async () => {
    if (child.exitCode === null && child.signalCode === null)
      process.kill(-pid, "SIGKILL");
    await ended;
  };
  closeBeforeRemoval(kill);
  const lock = indexLock(dir);
  await expect.poll(() => existsSync(lock), { interval: 10 }).toBe(true);
  const release = async () => {
    writeFileSync(go, "");
    await ended;
  };
  return { pid, release, kill };
}

/** A machine on which nothing runs that could hold a lock. */
export const NOBODY: Holders = {
  gits: async () => [],
  openers: async () => [],
};

/** Short times, so that a test waits for milliseconds. */
export const FAST: LockTimes = {
  pollMs: 10,
  ownQuietMs: 1000,
  sharedQuietMs: 5000,
  waitMs: 400,
};

/** What a run gives to its git commands, with the removals it was told of. */
export function asking(
  more: Omit<Partial<LockAsk>, "removing"> = {},
): LockAsk & { removed: LockRemovedPayload[] } {
  const removed: LockRemovedPayload[] = [];
  return {
    times: FAST,
    ...more,
    removed,
    removing: (one) => removed.push(one),
  };
}
