/**
 * Git worktree workspaces: the default branch tip as the base, several repositories side by
 * side, recovery when a task's folder is gone, and the user's checkout left alone.
 */
import { existsSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { factoryPaths } from "../../src/exec/home.js";
import { startPoint } from "../../src/registry/start-point.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import {
  cli,
  fakeDrivers,
  gateIdFrom,
  gitIn,
  makeRepo,
  taskIdFrom,
  useTemp,
  writeFactory,
  parseJson,
  present,
  saysOf,
} from "./helpers.js";

const temp = useTemp();

/** The fields of a logged event the test reads. */
const loggedEventSchema = z.looseObject({
  type: z.string(),
  payload: z.looseObject({}),
});

describe("git worktree workspaces", () => {
  it("reads the current default even when HEAD is unborn or origin/HEAD disappears", async () => {
    const dir = makeRepo(
      join(temp("tips"), "app"),
      "https://github.com/example/app.git",
    );
    const main = gitIn(dir, "rev-parse", "HEAD");
    expect(await startPoint(dir)).toBe(main);
    gitIn(dir, "update-ref", "refs/remotes/origin/HEAD", main);
    gitIn(dir, "symbolic-ref", "HEAD", "refs/heads/unborn");
    expect(await startPoint(dir)).toBe(main);
    gitIn(dir, "update-ref", "-d", "refs/remotes/origin/HEAD");
    await expect(startPoint(dir)).rejects.toThrow("no commit to start");
  });

  it("starts from a commit the checkout has, also when it is packed, behind a tag or gone", async () => {
    const dir = makeRepo(
      join(temp("objects"), "app"),
      "https://github.com/example/app.git",
    );
    const first = gitIn(dir, "rev-parse", "HEAD");
    gitIn(dir, "commit", "-q", "--allow-empty", "-m", "second");
    const second = gitIn(dir, "rev-parse", "HEAD");
    const origin = "refs/remotes/origin/HEAD";
    gitIn(dir, "tag", "-a", "-m", "the first", "v1", first);
    gitIn(dir, "update-ref", origin, gitIn(dir, "rev-parse", "v1"));
    expect(await startPoint(dir)).toBe(first);
    gitIn(dir, "update-ref", origin, second);
    gitIn(dir, "repack", "-q", "-a", "-d");
    expect(await startPoint(dir)).toBe(second);
    // A ref file that names a commit the checkout has not: the local tip is taken, as git does.
    const file = join(dir, ".git", ...origin.split("/"));
    writeFileSync(file, `${"d".repeat(40)}\n`);
    expect(await startPoint(dir)).toBe(second);
  });

  it("cuts the task branch from the default branch tip, not the checkout’s current branch", async () => {
    const home = temp("home");
    // An upstream repository and a clone of it (the clone has origin/HEAD -> origin/main).
    const upstream = makeRepo(
      join(temp("upstream"), "tip"),
      "https://github.com/acme-test/tip.git",
    );
    const bare = join(temp("bare"), "tip.git");
    gitIn(upstream, "clone", "-q", "--bare", upstream, bare);
    const clone = join(temp("clone"), "tip");
    gitIn(upstream, "clone", "-q", bare, clone);
    const mainTip = gitIn(clone, "rev-parse", "origin/main");
    // The user works on a feature branch with a commit of its own, and has uncommitted work.
    gitIn(clone, "checkout", "-q", "-b", "feature");
    gitIn(clone, "commit", "-q", "--allow-empty", "-m", "feature work");
    const featureTip = gitIn(clone, "rev-parse", "HEAD");
    expect(featureTip).not.toBe(mainTip);
    rmSync(join(clone, "README.md"));

    const factory = writeFactory(temp("factory"), {
      name: "tip-factory",
      repositories: [{ owner: "acme-test", name: "tip" }],
    });
    const drivers = fakeDrivers();
    const opts = { home, driverFactory: drivers.factory };
    expect(
      (
        await cli(
          ["register", factory, "--checkout", `acme-test/tip=${clone}`],
          opts,
        )
      ).code,
    ).toBe(0);
    // The clone's remote is a local path (no forge): the mapped checkout path selects the factory.
    const run = await cli(["run", "work from main"], { ...opts, cwd: clone });
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    const taskId = taskIdFrom(run.out);
    const cwd = present(drivers.calls()[0]?.cwd, "the first call's workspace");
    expect(gitIn(cwd, "merge-base", "HEAD", mainTip)).toBe(mainTip);
    expect(gitIn(cwd, "rev-parse", `ofs/${taskId}~0`)).toBe(
      gitIn(cwd, "rev-parse", "HEAD"),
    );
    expect(() =>
      gitIn(cwd, "merge-base", "--is-ancestor", featureTip, "HEAD"),
    ).toThrow();
    // The user's checkout: still on feature, same commit, the uncommitted deletion still there.
    expect(gitIn(clone, "rev-parse", "--abbrev-ref", "HEAD")).toBe("feature");
    expect(gitIn(clone, "rev-parse", "HEAD")).toBe(featureTip);
    expect(gitIn(clone, "status", "--porcelain")).toBe("D README.md");
    expect(existsSync(join(cwd, "README.md"))).toBe(true);
  });

  it("puts several repositories side by side and runs the agent in the workspace folder", async () => {
    const home = temp("home");
    const api = makeRepo(
      join(temp("api"), "api"),
      "git@github.com:acme-test/api.git",
    );
    const web = makeRepo(
      join(temp("web"), "web"),
      "git@github.com:acme-test/web.git",
    );
    const factory = writeFactory(temp("factory"), {
      name: "multi-factory",
      repositories: [
        { owner: "acme-test", name: "api" },
        { owner: "acme-test", name: "web" },
      ],
    });
    const drivers = fakeDrivers();
    const opts = { home, driverFactory: drivers.factory };
    expect(
      (
        await cli(
          [
            "register",
            factory,
            "--checkout",
            `acme-test/api=${api}`,
            "--checkout",
            `acme-test/web=${web}`,
          ],
          opts,
        )
      ).code,
    ).toBe(0);
    const run = await cli(["run", "touch both"], { ...opts, cwd: web });
    expect(run.err).toBe("");
    expect(run.code).toBe(0);
    const taskId = taskIdFrom(run.out);
    const cwd = present(drivers.calls()[0]?.cwd, "the first call's workspace");
    expect(readdirSync(cwd).toSorted()).toEqual([
      ".ofs-workspace.json",
      ".scratch",
      "api",
      "change.txt",
      "web",
    ]);
    expect(gitIn(join(cwd, "api"), "rev-parse", "--abbrev-ref", "HEAD")).toBe(
      `ofs/${taskId}`,
    );
    expect(gitIn(join(cwd, "web"), "rev-parse", "--abbrev-ref", "HEAD")).toBe(
      `ofs/${taskId}`,
    );
    expect(
      resolve(
        gitIn(
          join(cwd, "api"),
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ),
      ),
    ).toBe(join(api, ".git"));
    for (const repo of [api, web]) {
      expect(gitIn(repo, "rev-parse", "--abbrev-ref", "HEAD")).toBe("main");
      expect(gitIn(repo, "status", "--porcelain")).toBe("");
    }
    // The workspace folder is not a git work tree of its own: no head commits are recorded.
    const events = (await cli(["log", taskId, "--json"], opts)).out
      .trim()
      .split("\n")
      .map((l) => parseJson(loggedEventSchema, l));
    expect(
      events
        .filter((e) => e.type === "stage.started")
        .map((e) => e.payload["baseCommit"]),
    ).toEqual([null]);
    expect(
      (await cli(["answer", gateIdFrom(run.out), "approve"], opts)).out,
    ).toMatch(saysOf(taskId, "completed"));
  });

  it("recreates a deleted task folder on its branch, and leaves the user’s other worktrees alone", async () => {
    const home = temp("home");
    const repo = makeRepo(
      join(temp("repo"), "keep"),
      "git@github.com:acme-test/keep.git",
    );
    // The user's own worktree, whose folder is gone (git lists it as prunable).
    const mine = join(temp("mine"), "feature-wt");
    gitIn(repo, "worktree", "add", "-q", "-b", "mine", mine);
    rmSync(mine, { recursive: true, force: true });
    const provider = new GitWorktreeWorkspaces({ checkoutFor: () => repo });
    const paths = factoryPaths(
      { name: "keep-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const request = {
      paths,
      repositories: [{ owner: "acme-test", name: "keep" }],
      taskId: "t-abcdef",
      request: "x",
    };
    const first = await provider.prepare(request);
    expect(first.git).toBe(true);
    gitIn(first.cwd, "commit", "-q", "--allow-empty", "-m", "task work");
    const taskHead = gitIn(first.cwd, "rev-parse", "HEAD");
    // Idempotent.
    expect(await provider.prepare(request)).toEqual(first);
    // The task folder disappears; the next run recreates it on the same branch, with the same base.
    rmSync(join(paths.workspaces, "t-abcdef"), {
      recursive: true,
      force: true,
    });
    const again = await provider.prepare(request);
    expect(again.cwd).toBe(first.cwd);
    expect(again.baseCommit).toBe(first.baseCommit);
    expect(gitIn(again.cwd, "rev-parse", "HEAD")).toBe(taskHead);
    // The user's missing worktree is still registered: nothing was pruned.
    const listed = gitIn(repo, "worktree", "list", "--porcelain")
      .split("\n")
      .filter((l) => l.startsWith("worktree "))
      .map((l) => resolve(l.slice("worktree ".length)));
    expect(listed).toContain(mine);
  });

  it("names the task branch only when a worktree of the task is on one", async () => {
    const home = temp("home");
    const repo = makeRepo(
      join(temp("repo"), "named"),
      "git@github.com:acme-test/named.git",
    );
    const provider = new GitWorktreeWorkspaces({ checkoutFor: () => repo });
    const paths = factoryPaths(
      { name: "branch-factory", root: join(home, "f") },
      { OFS_HOME: home },
    );
    const withRepo = await provider.prepare({
      paths,
      repositories: [{ owner: "acme-test", name: "named" }],
      taskId: "t-abcdef",
      request: "x",
    });
    expect(withRepo.branch).toBe("ofs/t-abcdef");
    // A factory with no repository of its own gets a plain folder: there is no task branch, and
    // a command stage's `OFS_TASK_BRANCH` is then empty (docs/execution.md).
    const withNone = await provider.prepare({
      paths,
      repositories: [],
      taskId: "t-bcdefg",
      request: "x",
    });
    expect(withNone.git).toBe(false);
    expect(withNone.branch).toBeUndefined();
  });

  it("fails clearly when a repository has no checkout", async () => {
    const home = temp("home");
    const provider = new GitWorktreeWorkspaces({
      checkoutFor: () => undefined,
    });
    const paths = factoryPaths(
      { name: "x", root: join(home, "f") },
      { OFS_HOME: home },
    );
    await expect(
      provider.prepare({
        paths,
        repositories: [
          { owner: "acme-test", name: "gone", codeForge: "github" },
        ],
        taskId: "t-abcdef",
        request: "x",
      }),
    ).rejects.toThrow(
      "repository github:acme-test/gone has no checkout on this machine. Map it with: ofs checkout github:acme-test/gone <dir>",
    );
    // A deferred repository needs no checkout: a plain folder.
    const plain = await provider.prepare({
      paths,
      repositories: [{ owner: "acme-test", name: "later", deferred: true }],
      taskId: "t-ghjkmn",
      request: "x",
    });
    expect(plain).toMatchObject({ git: false, baseCommit: null });
  });
});
