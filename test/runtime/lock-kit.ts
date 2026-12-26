/**
 * Real git commands that hold a lock, for the tests of `src/registry/git-locks.ts`: a
 * `git commit -a` whose editor is open has written and closed `index.lock` and still holds it.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { holdersOf, type Holders } from "../../src/registry/git-holders.js";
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
    // It ends by itself when the test's folder is gone: a killed test must leave nothing looping.
    `while [ ! -e '${go}' ]; do [ -e "$0" ] || exit 1; sleep 0.05; done\necho 'by hand' > "$1"\n`,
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
  // The lock itself and not a time: a loaded machine can take over a second to start git, and
  // only git's end says that the lock never comes.
  let over = false;
  void ended.then(() => {
    over = true;
  });
  while (!existsSync(lock)) {
    if (over) throw new Error(`git ended and did not hold ${lock}`);
    await sleep(10);
  }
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

/**
 * What the system really says, of these processes alone. A git of another test file that is just
 * ending has no folder and would keep a lock, so a busy machine would decide the result.
 */
export function only(...pids: number[]): Holders {
  const real = holdersOf();
  return {
    gits: async () =>
      (await real.gits())?.filter(({ pid }) => pids.includes(pid)),
    openers: real.openers,
  };
}

/** `real` with the gits each look at it found, and a promise of the third look. */
export function watched(real: Holders) {
  const looks: number[][] = [];
  let reached: (() => void) | undefined;
  const third = new Promise<void>((done) => {
    reached = done;
  });
  const gits = async () => {
    const found = await real.gits();
    looks.push((found ?? []).map(({ pid }) => pid));
    if (looks.length === 3) reached?.();
    return found;
  };
  return { looks, third, holders: { ...real, gits } };
}

/** Longer than any test may run: a limit no lock made in a test reaches by itself. */
export const HOUR = 3_600_000;

/**
 * Short times, so that a test waits for milliseconds. A lock that has to stay too young for the
 * whole test needs a limit of `HOUR` instead: a slow machine lets these pass.
 */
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
