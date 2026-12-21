/**
 * The stage's commit concludes a merge the agent left in progress (docs/delivery.md, "Syncing with
 * the target branch"): a conflict resolved to the branch's own side changes no path, and the merge
 * must still be committed, or the branch would not hold what it merged.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factoryPaths } from "../../src/exec/home.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { gitIn, makeRepo, useTemp } from "./helpers.js";

const temp = useTemp();

describe("the commit of a stage", () => {
  it("concludes a merge whose resolution kept the branch's own files", async () => {
    const home = temp("home");
    const checkout = makeRepo(
      join(temp("repo"), "merge"),
      "git@github.com:acme-test/merge.git",
    );
    const provider = new GitWorktreeWorkspaces({ checkoutFor: () => checkout });
    const paths = factoryPaths(
      { name: "merge-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const taskId = "t-merge1";
    const ask = {
      paths,
      repositories: [{ owner: "acme-test", name: "merge" }],
      taskId,
      request: "x",
    };
    const prepared = await provider.prepare(ask);
    const dir = prepared.cwd;
    const branch = `ofs/${taskId}`;
    gitIn(dir, "checkout", "-q", "-b", "side");
    writeFileSync(join(dir, "a.txt"), "theirs\n");
    gitIn(dir, "add", ".");
    gitIn(dir, "commit", "-q", "-m", "theirs");
    const side = gitIn(dir, "rev-parse", "HEAD");
    gitIn(dir, "checkout", "-q", branch);
    writeFileSync(join(dir, "a.txt"), "ours\n");
    gitIn(dir, "add", ".");
    gitIn(dir, "commit", "-q", "-m", "ours");
    const ours = gitIn(dir, "rev-parse", "HEAD");
    expect(() => gitIn(dir, "merge", "-q", "--no-edit", "side")).toThrow();
    gitIn(dir, "checkout", "--ours", "a.txt");
    gitIn(dir, "add", "a.txt");
    // Resolved to the branch's own side: nothing differs from HEAD, the merge is in progress.
    expect(gitIn(dir, "status", "--porcelain")).toBe("");
    const commits = await provider.commit({
      ...ask,
      message: "ofs: implement",
    });
    expect(commits).toHaveLength(1);
    expect(gitIn(dir, "rev-parse", "HEAD^1")).toBe(ours);
    expect(gitIn(dir, "rev-parse", "HEAD^2")).toBe(side);
    // Nothing left to conclude: a second commit makes none.
    expect(await provider.commit({ ...ask, message: "again" })).toEqual([]);
  });
});
