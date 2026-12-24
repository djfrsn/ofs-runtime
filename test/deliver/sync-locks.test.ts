/**
 * The move of a task's branch to the sync's merge when a git lock is in the way
 * (docs/execution.md, "Git locks"), on real git repositories.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { syncTarget } from "../../src/deliver/sync.js";
import { advanceToMerge } from "../../src/deliver/sync-advance.js";
import { git } from "../helpers/delivery.js";
import { useTemp } from "../runtime/helpers.js";
import { asking, FAST, HOUR, leaveLock, NOBODY } from "../runtime/lock-kit.js";
import { moveMain, setup, TASK } from "./sync-setup.js";

const temp = useTemp();
const BRANCH = `refs/heads/ofs/${TASK}`;

/** A merge the sync made, and the branch still at its parent. */
async function synced() {
  const s = setup(temp, { "feature.txt": "new\n" });
  moveMain(temp, s.remote, { "other.txt": "theirs\n" });
  const merged = (await syncTarget(s.ask)).payload.merged ?? "";
  return {
    ...s,
    gitDir: git(s.dir, "rev-parse", "--absolute-git-dir"),
    to: { ...s.ask, from: s.head, to: merged },
  };
}

describe("moving the branch to a merge past a git lock", () => {
  it.each([
    ["the index", "index.lock"],
    ["HEAD", "HEAD.lock"],
    ["the branch", `../../${BRANCH}.lock`],
  ])("removes a dead lock of %s and moves on", async (_name, name) => {
    const { dir, gitDir, to } = await synced();
    const lock = leaveLock(join(gitDir, name), 60_000);
    const locks = asking({ holders: NOBODY });
    expect(await advanceToMerge({ ...to, locks })).toEqual({});
    expect(git(dir, "rev-parse", BRANCH)).toBe(to.to);
    expect(git(dir, "symbolic-ref", "HEAD")).toBe(BRANCH);
    expect(git(dir, "status", "--porcelain")).toBe("");
    expect(locks.removed.map((r) => r.file)).toEqual([lock]);
  });

  it("moves no file while HEAD is locked by what may be a live git", async () => {
    const { dir, gitDir, head, to } = await synced();
    leaveLock(join(gitDir, "HEAD.lock"));
    const times = { ...FAST, sharedQuietMs: HOUR };
    const locks = asking({ holders: NOBODY, times });
    await expect(advanceToMerge({ ...to, locks })).rejects.toThrow("HEAD.lock");
    expect(git(dir, "status", "--porcelain")).toBe("");
    expect(git(dir, "rev-parse", "HEAD")).toBe(head);
  });
});
