/**
 * A start several tests of one file take up: a task brought to some point by the real runtime,
 * once, and put back for each test as it was then. For tests whose first steps are the same, so
 * that these are not run again in each of them.
 *
 * Everything the start made is in one folder. A copy of it is kept, and each test gets the folder
 * back **at the same path**, because a home, a checkout and its worktrees name each other by their
 * absolute paths. So only one test has it at a time: under `describe.concurrent` the others wait
 * for it. Nothing may be open in the folder when the start is made and when a test ends.
 */
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";

/** How a file makes its folders (`useTemp("file")`). */
type Temp = (prefix: string) => string;

/** A folder and what is in it now; `git` and SQLite have closed every file. */
interface Kept<T> {
  root: string;
  copy: string;
  start: T;
}

const REMOVE = {
  recursive: true,
  force: true,
  maxRetries: 5,
  retryDelay: 100,
} as const;

/**
 * `make` brings a task to the point the tests start from, in folders its `temp` gives it, and
 * returns what they need of it. The function returned gives a test that start, untouched, until
 * the test has finished: pass the `onTestFinished` of the test's own context.
 */
export function keptStart<T>(
  temp: Temp,
  make: (temp: Temp) => Promise<T>,
): (onTestFinished: (done: () => void) => void) => Promise<T> {
  let kept: Promise<Kept<T>> | undefined;
  let last: Promise<void> = Promise.resolve();
  const build = async (): Promise<Kept<T>> => {
    const root = temp("start");
    const start = await make((name) => mkdtempSync(join(root, `${name}-`)));
    const copy = join(temp("kept"), "copy");
    cpSync(root, copy, { recursive: true, preserveTimestamps: true });
    return { root, copy, start };
  };
  return async (onTestFinished) => {
    const before = last;
    last = new Promise((resolve) => onTestFinished(resolve));
    await before;
    kept ??= build();
    const { root, copy, start } = await kept;
    rmSync(root, REMOVE);
    mkdirSync(root);
    cpSync(copy, root, { recursive: true, preserveTimestamps: true });
    return start;
  };
}
