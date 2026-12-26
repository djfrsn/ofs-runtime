/**
 * The push of a delivery: exactly `refs/heads/<the task's branch>` to the remote the task's
 * checkout was cloned from. The target branch is never pushed, and no push is ever forced: a
 * remote that refuses the push as not fast-forward fails the stage's attempt (decision 234; the
 * force push with lease at a gate belongs to the part of 0.2.4 that needs it).
 */
import type { NewEvent } from "../exec/events.js";
import { readRef } from "../registry/git-files.js";
import { lastingFix } from "./lasting.js";
import { tail } from "./programs.js";
import type { DeliveryTarget, RunTool, Step } from "./target.js";

/** Never run the user's hooks, and never let git ask for anything. */
const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];

/** What git says when the remote holds commits the branch being pushed does not. */
const NOT_FAST_FORWARD = /non-fast-forward|fetch first|stale info|\[rejected]/i;

/** What git says of a branch it moved on the remote: `   1f2e3d4..5a6b7c8  <from> -> <to>`. */
const MOVED = /^\s+([0-9a-f]{7,64})\.\.[0-9a-f]{7,64}\s/m;

/** What git says of a push that moved nothing: the remote held the commit already. */
const HELD = /^Everything up-to-date$/m;

/**
 * The commit the task's branch points at: what a push would put on the remote, and the commit
 * the description is written for. It is read before anything is pushed, because the key functions
 * of the description are checked against it and a bad one still fails the attempt.
 */
export async function branchCommit(
  git: string,
  target: DeliveryTarget,
  run: RunTool,
  guarded?: { pending: readonly NewEvent[]; pinned?: string | undefined },
): Promise<Step<{ commit: string; source: string }>> {
  const ref = `refs/heads/${target.branch}`;
  let commit = readRef(target.dir, ref)?.id;
  if (commit === undefined) {
    const result = await run(
      git,
      ["-C", target.dir, "rev-parse", "--verify", ref],
      target.dir,
    );
    commit = result.stdout.trim();
    if (result.code !== 0 || !/^[0-9a-f]{40,64}$/.test(commit)) {
      return {
        problem: {
          cause: "push-failed",
          reason: `the task's branch ${target.branch} has no commit to push (${tail(result.stderr)})`,
        },
      };
    }
  }
  if (guarded) {
    // The final check belongs to this still-pending step. Never consult an older pass.
    const check = guarded.pending.findLast(
      (event) => event.type === "check.ran",
    );
    // A stage without checks has none: its commit is the clean one this step found in the worktree.
    const verified =
      check === undefined
        ? guarded.pinned
        : check.payload.passed
          ? check.payload.checkedCommit
          : undefined;
    if (verified === undefined || verified !== commit)
      return {
        problem: {
          cause: "push-failed",
          reason:
            "The task branch does not match this delivery's verified commit.",
        },
      };
  }
  return { commit, source: guarded ? commit : ref };
}

/**
 * Pushes only to the task's branch. For guarded deliveries pin the source to the verified
 * commit so that even a branch move during description generation cannot change it. `before` is
 * where the branch was on the remote: abbreviated when this push moved it, `head` itself when it
 * was there already, and undefined for a branch the push made.
 */
export async function pushTaskBranch(
  git: string,
  target: DeliveryTarget,
  run: RunTool,
  head: { commit: string; source: string },
): Promise<Step<{ commit: string; before: string | undefined }>> {
  const ref = `refs/heads/${target.branch}`;
  const pushed = await run(
    git,
    [
      "-C",
      target.dir,
      ...NO_HOOKS,
      "push",
      "--no-verify",
      target.remote,
      `${head.source}:${ref}`,
    ],
    target.dir,
  );
  if (pushed.code === 0) {
    const before = HELD.test(pushed.stderr)
      ? head.commit
      : MOVED.exec(pushed.stderr)?.[1];
    return { commit: head.commit, before };
  }
  const output = `${pushed.stdout}\n${pushed.stderr}`;
  if (NOT_FAST_FORWARD.test(output)) {
    return {
      problem: {
        cause: "remote-moved",
        reason: `the remote moved: ${target.remote} refused the push of ${target.branch} because it holds commits this branch does not have, and the runtime never forces a push. Take the remote's commits into the branch (git fetch and merge) and let the stage run again`,
      },
    };
  }
  const fix = lastingFix(pushed);
  return {
    problem: {
      cause: "push-failed",
      reason: `the push of ${target.branch} to ${target.remote} failed: ${tail(output)}${fix === undefined ? "" : `; ${fix}`}`,
      lasts: fix !== undefined,
    },
  };
}
