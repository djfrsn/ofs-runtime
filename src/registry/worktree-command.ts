/**
 * The git commands that add or remove a worktree, one at a time in a repository.
 *
 * git writes a worktree's folder under `.git/worktrees/` file by file, and every such command
 * reads the folders of all the others: one that meets a folder half written fails
 * (D-worktree-race-1). So within this process each waits for the one before it, by the
 * repository's common git directory: two paths of one repository share a turn, two repositories
 * do not. Another process (a second runner, `ofs clean`, the user's own git) is not part of
 * that turn, so a command that failed for a half-written folder or a held lock is tried again a
 * few times. Nothing is written for either, so a killed process leaves nothing behind.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { commonDirOf, git, realPath, type GitResult } from "./git.js";

/** The waits before each new try. With git's own short wait for a lock, about a second in all. */
const WAITS_MS = [50, 100, 150, 200];

/**
 * What git says when another git command is in the middle of something. The reason after
 * `commondir` is left open: git prints the last system error, which means nothing when the file
 * was there and still empty (`Undefined error: 0`, `Success`).
 */
const BUSY = [
  /failed to read .*worktrees\/[^/]+\/commondir: /,
  /Unable to create '.+\.lock': File exists/,
  /could not lock config file .+: File exists/,
];

/** git's messages untranslated, whatever the user's language: `BUSY` is matched against them. */
const UNTRANSLATED = { LANGUAGE: "C" };

/** The end of the last command given a turn, by common git directory. It never rejects. */
const turns = new Map<string, Promise<void>>();

/** The line of git's error that says another git command is at work, when there is one. */
export function busyLine(stderr: string): string | undefined {
  return stderr
    .split("\n")
    .find((line) => BUSY.some((pattern) => pattern.test(line)));
}

/** Runs `work` once every earlier work of the same repository has ended. */
async function inTurn<T>(checkout: string, work: () => Promise<T>): Promise<T> {
  const key = commonDirOf(checkout) ?? realPath(checkout);
  const mine = (turns.get(key) ?? Promise.resolve()).then(work);
  const ended = mine.then(
    () => undefined,
    () => undefined,
  );
  turns.set(key, ended);
  try {
    return await mine;
  } finally {
    if (turns.get(key) === ended) turns.delete(key);
  }
}

/**
 * Runs one `git worktree add` or `remove` in its turn. `args` is asked before every try, because
 * a try that failed may have made the branch already. The result is the last try's; like `git`,
 * this does not throw for a non-zero exit. `run` is for tests.
 */
export function worktreeCommand(
  checkout: string,
  args: () => readonly string[] | Promise<readonly string[]>,
  run: typeof git = git,
): Promise<GitResult> {
  const once = async () => run(checkout, await args(), 60_000, UNTRANSLATED);
  return inTurn(checkout, async () => {
    let result = await once();
    for (const wait of WAITS_MS) {
      if (result.code === 0 || busyLine(result.stderr) === undefined) break;
      await sleep(wait);
      result = await once();
    }
    return result;
  });
}
