/**
 * The branch the git worktree provider puts a task's worktrees on, and what a reader of those
 * worktrees reports (decision D-key-3): the name the task's creation recorded, never the workspace
 * manifest, which is a file an agent can write; and no shared task branch when the worktrees of
 * one task are on different branches.
 *
 * The end-to-end path — the branch git makes, `--onto`, cleaning, a task created before the
 * change — is in `ticket-branch.test.ts`.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { factoryPaths, taskWorkspacePath } from "../../src/exec/home.js";
import { writeManifest } from "../../src/registry/manifest.js";
import { taskWorktrees } from "../../src/registry/task-worktrees.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { gitIn, makeRepo, present, useTemp } from "./helpers.js";
import { KEY, setManifestBranch } from "./ticket-helpers.js";

const temp = useTemp();

describe("the branch the workspace provider is given", () => {
  it("takes no branch name from the workspace manifest, which an agent can write", async () => {
    const home = temp("manifest-home");
    const checkout = makeRepo(
      join(temp("manifest-repo"), "manifest"),
      "git@github.com:acme-test/manifest.git",
    );
    const provider = new GitWorktreeWorkspaces({ checkoutFor: () => checkout });
    const paths = factoryPaths(
      { name: "manifest-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const taskId = "t-mnfst1";
    const repositories = [{ owner: "acme-test", name: "manifest" }];
    const ask = { paths, repositories, taskId, request: "x" };
    const first = await provider.prepare(ask);
    const old = `ofs/${taskId}`;
    expect(first.branch).toBe(old);

    // An agent rewrites the manifest to name another branch. The task's log records no workspace
    // yet (an older task whose first stage started without one), so the next prepare has nothing
    // in `recorded`: it must still use the name the runtime decides, not the file's.
    setManifestBranch(
      taskWorkspacePath(paths, taskId),
      "ofs/written-by-an-agent",
    );
    const again = await provider.prepare(ask);
    expect(again.branch).toBe(old);
    expect(present(again.repos, "the prepared repositories")[0]?.branch).toBe(
      old,
    );
    expect(
      gitIn(checkout, "branch", "--list", "ofs/*", "--format=%(refname:short)"),
    ).toBe(old);
  });
});

describe("what a reader of a task's worktrees reports", () => {
  it("reports the logged repositories and their branches, whatever the manifest holds", async () => {
    const home = temp("reader-home");
    const checkout = makeRepo(
      join(temp("reader-repo"), "reader"),
      "git@github.com:acme-test/reader.git",
    );
    const provider = new GitWorktreeWorkspaces({ checkoutFor: () => checkout });
    const paths = factoryPaths(
      { name: "reader-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const taskId = "t-rdr123";
    const made = await provider.prepare({
      paths,
      repositories: [{ owner: "acme-test", name: "reader" }],
      taskId,
      request: "x",
      branch: `ofs/${KEY}-${taskId}`,
    });
    const dir = taskWorkspacePath(paths, taskId);
    const logged = present(made.repos, "the prepared repositories");

    // Without the log, a reader has only the manifest and reports what it says.
    setManifestBranch(dir, "ofs/written-by-an-agent");
    expect(taskWorktrees(dir).map((w) => w.branch)).toEqual([
      "ofs/written-by-an-agent",
    ]);
    // With the log, every worktree is the log's: its repositories, folders and branches. The
    // rewritten manifest changes nothing a reader shows (decision D-key-3).
    expect(taskWorktrees(dir, { logged })).toMatchObject([
      { repository: "acme-test/reader", branch: `ofs/${KEY}-${taskId}` },
    ]);

    // A manifest entry of a repository the log does not name is left out, and a logged repository
    // the manifest has lost is still reported.
    writeManifest(dir, {
      repos: [
        {
          repo: "acme-test/elsewhere",
          dir: "elsewhere",
          branch: "ofs/not-this-task",
          baseCommit: "0".repeat(40),
        },
      ],
    });
    const read = taskWorktrees(dir, { logged });
    expect(read.map((w) => w.repository)).toEqual(["acme-test/reader"]);
    expect(read[0]?.branch).toBe(`ofs/${KEY}-${taskId}`);
    expect(taskWorktrees(dir).map((w) => w.repository)).toEqual([
      "acme-test/elsewhere",
    ]);
  });

  it("reports the branch the task's creation recorded when its workspace is not logged yet", async () => {
    const home = temp("cutshort-home");
    const checkout = makeRepo(
      join(temp("cutshort-repo"), "cutshort"),
      "git@github.com:acme-test/cutshort.git",
    );
    const provider = new GitWorktreeWorkspaces({ checkoutFor: () => checkout });
    const paths = factoryPaths(
      { name: "cutshort-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const taskId = "t-cutsh1";
    const branch = `ofs/${KEY}-${taskId}`;
    await provider.prepare({
      paths,
      repositories: [{ owner: "acme-test", name: "cutshort" }],
      taskId,
      request: "x",
      branch,
    });
    // The worktree is made and the manifest written, and then the process dies before
    // `workspace.prepared`: the log records no workspace, and the manifest is all there is. The
    // name the task's **creation** recorded is still better than the file's (decision D-key-3).
    const dir = taskWorkspacePath(paths, taskId);
    setManifestBranch(dir, "ofs/written-by-an-agent");
    expect(taskWorktrees(dir).map((w) => w.branch)).toEqual([
      "ofs/written-by-an-agent",
    ]);
    expect(taskWorktrees(dir, { branch }).map((w) => w.branch)).toEqual([
      branch,
    ]);
    // A task created before the name was recorded is read on the branch a run would make for it,
    // `ofs/<task id>`, and not on the manifest's either (decision D-key-3).
    expect(
      taskWorktrees(dir, { branch: `ofs/${taskId}` }).map((w) => w.branch),
    ).toEqual([`ofs/${taskId}`]);
  });

  it("reports no worktree for a task whose log records none, and takes no checkout of another folder", async () => {
    const home = temp("empty-home");
    const checkout = makeRepo(
      join(temp("empty-repo"), "empty"),
      "git@github.com:acme-test/empty.git",
    );
    const provider = new GitWorktreeWorkspaces({ checkoutFor: () => checkout });
    const paths = factoryPaths(
      { name: "empty-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const taskId = "t-empty1";
    const made = await provider.prepare({
      paths,
      repositories: [{ owner: "acme-test", name: "empty" }],
      taskId,
      request: "x",
    });
    const dir = taskWorkspacePath(paths, taskId);
    const logged = present(made.repos, "the prepared repositories");

    // A log that records **no** worktree (a plain folder) says the task has none, however many
    // the manifest claims: an empty record is a record, not a missing one (decision 235).
    expect(taskWorktrees(dir, { logged: [] })).toEqual([]);
    expect(taskWorktrees(dir, { logged })).toHaveLength(1);

    // A manifest entry of the right repository but another folder may not say which checkout the
    // logged worktree belongs to: `ofs show` reads the branch's head there and `ofs clean`
    // removes the worktree there.
    writeManifest(dir, {
      repos: [
        {
          repo: "acme-test/empty",
          dir: "somewhere-else",
          branch: `ofs/${taskId}`,
          baseCommit: "0".repeat(40),
          checkout: join(home, "not-the-checkout"),
        },
      ],
    });
    const read = taskWorktrees(dir, { logged });
    expect(read).toHaveLength(1);
    expect(read[0]?.checkout).not.toBe(join(home, "not-the-checkout"));
    // The worktree folder is still the log's, so the checkout it finds is the real one.
    expect(read[0]?.checkout).toBe(checkout);
  });
});

describe("the task branch of a workspace of several worktrees", () => {
  it("names none when the logged branches differ", async () => {
    const home = temp("several-home");
    const first = makeRepo(
      join(temp("several-a"), "alpha"),
      "git@github.com:acme-test/alpha.git",
    );
    const second = makeRepo(
      join(temp("several-b"), "beta"),
      "git@github.com:acme-test/beta.git",
    );
    const provider = new GitWorktreeWorkspaces({
      checkoutFor: (repo) => (repo.name === "alpha" ? first : second),
    });
    const paths = factoryPaths(
      { name: "several-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const taskId = "t-svrl22";
    const repositories = [
      { owner: "acme-test", name: "alpha" },
      { owner: "acme-test", name: "beta" },
    ];
    const made = await provider.prepare({
      paths,
      repositories,
      taskId,
      request: "x",
      branch: `ofs/${KEY}-${taskId}`,
    });
    // Both worktrees are on the one branch the task's creation chose, so that is the task branch
    // a command stage is given (`OFS_TASK_BRANCH`, docs/execution.md).
    expect(made.branch).toBe(`ofs/${KEY}-${taskId}`);
    const repos = present(made.repos, "the prepared repositories");
    expect(repos.map((r) => r.branch)).toEqual([
      `ofs/${KEY}-${taskId}`,
      `ofs/${KEY}-${taskId}`,
    ]);

    // A log that holds a different branch per worktree names no shared branch at all: a name that
    // holds in one worktree of two is no task branch.
    const mixed = await provider.prepare({
      paths,
      repositories,
      taskId,
      request: "x",
      recorded: [
        { ...repos[0]!, branch: `ofs/${KEY}-${taskId}` },
        { ...repos[1]!, branch: `ofs/${taskId}` },
      ],
    });
    expect(mixed.branch).toBeUndefined();
  });
});
