/**
 * The move of a task's branch to the sync's merge when a git lock is in the way
 * (docs/execution.md, "Git locks"), on real git repositories.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { advanceToMerge } from "../../src/deliver/sync-advance.js";
import { git } from "../helpers/delivery.js";
import { headRef, refOf } from "../helpers/repo-again.js";
import { useTemp } from "../runtime/helpers.js";
import { asking, FAST, HOUR, leaveLock, NOBODY } from "../runtime/lock-kit.js";
import { synced, TASK } from "./sync-setup.js";

const temp = useTemp();
const BRANCH = `refs/heads/ofs/${TASK}`;

/** A merge the sync made, and the branch still at its parent. */
async function merged() {
  const { s, to } = await synced(temp);
  return { ...s, to, gitDir: git(s.dir, "rev-parse", "--absolute-git-dir") };
}

describe("moving the branch to a merge past a git lock", () => {
  it.each([
    ["the index", "index.lock"],
    ["HEAD", "HEAD.lock"],
    ["the branch", `../../${BRANCH}.lock`],
  ])("removes a dead lock of %s and moves on", async (_name, name) => {
    const { dir, gitDir, to } = await merged();
    const lock = leaveLock(join(gitDir, name), 60_000);
    const locks = asking({ holders: NOBODY });
    expect(await advanceToMerge({ ...to, locks })).toEqual({});
    expect(refOf(dir, BRANCH)).toBe(to.to);
    expect(headRef(dir)).toBe(BRANCH);
    expect(git(dir, "status", "--porcelain")).toBe("");
    expect(locks.removed.map((r) => r.file)).toEqual([lock]);
  });

  it("moves no file while HEAD is locked by what may be a live git", async () => {
    const { dir, gitDir, head, to } = await merged();
    leaveLock(join(gitDir, "HEAD.lock"));
    const times = { ...FAST, sharedQuietMs: HOUR };
    const locks = asking({ holders: NOBODY, times });
    await expect(advanceToMerge({ ...to, locks })).rejects.toThrow("HEAD.lock");
    expect(git(dir, "status", "--porcelain")).toBe("");
    expect(refOf(dir)).toBe(head);
  });
});
