// @module-tag protection
import { expect, it } from "vitest";
import { branchCommit, pushTaskBranch } from "../../src/deliver/push.js";
import { newEvent } from "../../src/exec/events.js";

const target = {
  dir: ".",
  remote: "origin",
  branch: "ofs/task",
  base: "main",
  repository: "owner/app",
};

const check = (checkedCommit: string, passed = true) =>
  newEvent("check.ran", {
    checkedCommit,
    visit: 1,
    attempt: 1,
    name: "gate",
    command: "test",
    passed,
    exitCode: passed ? 0 : 1,
    timedOut: false,
    durationMs: 1,
    output: { text: "", sha256: "0".repeat(64), size: 0 },
  });

it("pins a guarded push to the branch tip checked in this step", async () => {
  const commit = "a".repeat(40);
  const calls: string[] = [];
  const run = async (_file: string, args: readonly string[]) => {
    calls.push(args.join(" "));
    return { code: 0, stdout: commit, stderr: "" };
  };
  const other = "b".repeat(40);
  for (const guard of [
    { pending: [] },
    { pending: [check(other)] },
    { pending: [check(commit), check(commit, false)] },
    // A check that failed is not made good by the commit the stage found.
    { pending: [check(commit, false)], pinned: commit },
    // No check: only the clean commit the step found is pushed.
    { pending: [], pinned: other },
  ])
    expect(await branchCommit("git", target, run, guard)).toHaveProperty(
      "problem",
    );
  expect(
    await branchCommit("git", target, run, { pending: [], pinned: commit }),
  ).toEqual({ commit, source: commit });
  const head = await branchCommit("git", target, run, {
    pending: [check(commit)],
  });
  if ("problem" in head) throw new Error(head.problem.reason);
  await pushTaskBranch("git", target, run, head);
  expect(calls.at(-1)).toContain(
    `push --no-verify origin ${commit}:refs/heads/ofs/task`,
  );
});
