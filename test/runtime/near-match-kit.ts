/**
 * What the tests of the near match share (`near-match.test.ts`, `near-match-answer.test.ts`): a
 * failed task with 42 lines of work, and a commit on `main` that holds 41 of them.
 */
import { execFileSync } from "node:child_process";
import { expect } from "vitest";
import { z } from "zod";
import { commit, type Failed, failedTask } from "./found-work-kit.js";
import { parseJson } from "./helpers.js";

export const FILE = "work.txt";
/** `count` numbered lines, the ones in `changed` corrected by hand. */
export const text = (count: number, changed: readonly number[] = []) =>
  Array.from(
    { length: count },
    (_, i) => `line ${i}${changed.includes(i) ? " corrected" : ""}\n`,
  ).join("");
export const firstLines = (count: number) =>
  Array.from({ length: count }, (_, i) => i);

/**
 * `count` times two commits on `main` of a checkout without the file: one adds it with 11 of 12 lines
 * as the task has them, the other takes it away again. One `git fast-import` makes them all. The
 * files of the checkout stay as they are, which is how the last commit has them.
 */
export function addedAndRemoved(checkout: string, count: number): void {
  const at = `${Math.floor(Date.now() / 1000)} +0000`;
  const commitOf = (message: string, change: string) =>
    `commit refs/heads/main
committer ofs-test <ofs-test@example.invalid> ${at}
data ${message.length}
${message}
${change}
`;
  const input = Array.from({ length: count }, (_, i) => text(12, [i % 12]))
    .flatMap((one) => [
      `M 100644 inline ${FILE}\ndata ${Buffer.byteLength(one)}\n${one}`,
      `D ${FILE}\n`,
    ])
    .map((change, i) =>
      commitOf(
        i % 2 === 0 ? "work" : "away",
        // The first follows what the branch has; each other follows the one before it.
        i === 0 ? `from refs/heads/main^0\n${change}` : change,
      ),
    )
    .join("");
  execFileSync("git", ["fast-import", "--quiet"], { cwd: checkout, input });
}

const Logged = z.looseObject({
  type: z.string(),
  payload: z.looseObject({ kind: z.string().optional() }),
});

/** The payloads of the task's `task.near_match` events. */
export async function nearMatches(s: Failed) {
  const { out } = await s.ofs(["log", s.taskId, "--json"]);
  return out
    .trim()
    .split("\n")
    .map((line) => parseJson(Logged, line))
    .filter((event) => event.type === "task.near_match")
    .map((event) => event.payload);
}

/** A failed task that added 42 lines, and the commit on `main` that holds 41 of them. */
export async function corrected(): Promise<{ s: Failed; at: string }> {
  const s = await failedTask();
  commit(s.worktree, { [FILE]: text(42) });
  const at = commit(
    s.checkout,
    { [FILE]: text(42, [7]) },
    "Add the lines (#9)\n\nBy hand.",
  );
  return { s, at };
}

/** The same with the near match recorded. */
export async function waiting() {
  const made = await corrected();
  await made.s.start();
  expect(await nearMatches(made.s)).toHaveLength(1);
  return made;
}
