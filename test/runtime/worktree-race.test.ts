/**
 * Tasks that start or are cleaned at the same moment in one checkout: one `git worktree` command
 * at a time within a process, and a short bounded retry for what another process causes
 * (D-worktree-race-1, D-worktree-race-2). git is real except where a test counts its tries.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withCheckout } from "../../src/proof/checkout.js";
import { factoryPaths, taskWorkspacePath } from "../../src/exec/home.js";
import type { GitResult } from "../../src/registry/git.js";
import { removeTaskWorktrees } from "../../src/registry/task-worktrees.js";
import { worktreeCommand } from "../../src/registry/worktree-command.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { gitIn, makeRepo, useTemp } from "./helpers.js";

const temp = useTemp();

const OK: GitResult = { code: 0, stdout: "", stderr: "" };
const HALF_WRITTEN: GitResult = {
  code: 128,
  stdout: "",
  stderr:
    "Preparing worktree (new branch 'ofs/x')\nfatal: failed to read .git/worktrees/demo-app/commondir: Undefined error: 0\n",
};

/** A checkout, and a provider that prepares tasks in it. */
function setup() {
  const home = temp("home");
  const repo = makeRepo(
    join(temp("repo"), "demo-app"),
    "https://github.com/example/demo-app.git",
  );
  const paths = factoryPaths(
    { name: "race-factory", root: join(home, "f") },
    { OFS_HOME: home },
  );
  const provider = () => new GitWorktreeWorkspaces({ checkoutFor: () => repo });
  const request = (taskId: string) => ({
    paths,
    repositories: [{ owner: "example", name: "demo-app" }],
    taskId,
    request: "x",
  });
  return { repo, paths, provider, request };
}

/** What others find while a `git worktree add` writes: `commondir` is there and still empty. */
function halfWritten(repo: string): string {
  const dir = join(repo, ".git", "worktrees", "half");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "gitdir"), "/nowhere/demo-app/.git\n");
  writeFileSync(join(dir, "commondir"), "");
  return dir;
}

/** The lock git takes to make the branch of `taskId`, as another process holds it. */
function heldLock(repo: string, taskId: string): string {
  const lock = join(repo, ".git", "refs", "heads", "ofs", `${taskId}.lock`);
  mkdirSync(join(lock, ".."), { recursive: true });
  writeFileSync(lock, "");
  return lock;
}

/** Takes the turn of `checkout` until `release` is called. */
function holdTurn(checkout: string) {
  const waiting: ((result: GitResult) => void)[] = [];
  const held = new Promise<GitResult>((done) => {
    waiting.push(done);
  });
  const ended = worktreeCommand(
    checkout,
    () => [],
    () => held,
  );
  return { release: () => waiting.forEach((done) => done(OK)), ended };
}

/** A stand-in for git that gives these results in turn, and how often it was asked. */
function scripted(results: GitResult[]) {
  const asked: string[][] = [];
  return {
    asked,
    run: async (_cwd: string, args: readonly string[]) => {
      asked.push([...args]);
      return results[asked.length - 1] ?? OK;
    },
  };
}

describe("worktrees made and removed at the same moment", () => {
  it("prepares 12 tasks of one checkout at once, each on its own branch", async () => {
    const { repo, provider, request } = setup();
    const workspaces = provider();
    const ids = Array.from({ length: 12 }, (_, i) => `t-race${i}`);
    const made = await Promise.all(
      ids.map((id) => workspaces.prepare(request(id))),
    );
    for (const [i, { cwd }] of made.entries())
      expect(gitIn(cwd, "symbolic-ref", "HEAD")).toBe(
        `refs/heads/ofs/${ids[i]}`,
      );
    expect(gitIn(repo, "worktree", "list").split("\n")).toHaveLength(13);
  });

  it("runs one command at a time in a checkout: adding, removing and the checkout of a proof", async () => {
    const { repo, paths, provider, request } = setup();
    const old = await provider().prepare(request("t-old"));
    const head = gitIn(repo, "rev-parse", "HEAD");
    // Another path of the same repository shares the turn.
    const turn = holdTurn(old.cwd);
    const proof = join(temp("proof"), "head");
    const work = Promise.all([
      provider().prepare(request("t-one")),
      provider().prepare(request("t-two")),
      removeTaskWorktrees(taskWorkspacePath(paths, "t-old")),
      withCheckout(repo, head, proof, async (dir) =>
        existsSync(join(dir, "README.md")),
      ),
    ]);
    // Long enough for commands that did not wait to have shown an effect.
    await new Promise((done) => setTimeout(done, 300));
    expect(gitIn(repo, "branch", "--list", "ofs/t-one", "ofs/t-two")).toBe("");
    expect(existsSync(old.cwd)).toBe(true);
    expect(existsSync(proof)).toBe(false);
    turn.release();
    const [one, two, removed, proved] = await work;
    expect(existsSync(one.cwd) && existsSync(two.cwd)).toBe(true);
    expect(removed.map((r) => r.result)).toEqual(["removed"]);
    expect(proved).toBe(true);
    await turn.ended;
  });

  it("does not make one checkout wait for another", async () => {
    const busy = setup();
    const free = setup();
    const turn = holdTurn(busy.repo);
    const made = await free.provider().prepare(free.request("t-free"));
    expect(existsSync(made.cwd)).toBe(true);
    turn.release();
    await turn.ended;
  });

  it("gives the turn on after a command that threw", async () => {
    const { repo } = setup();
    const broken = worktreeCommand(
      repo,
      () => [],
      () => Promise.reject(new Error("git is not installed")),
    );
    const next = worktreeCommand(repo, () => [], scripted([OK]).run);
    await expect(broken).rejects.toThrow("git is not installed");
    expect(await next).toEqual(OK);
  });
});

describe("another process at work in the checkout", () => {
  it("waits for a lock that is held for a moment", async () => {
    const { repo, provider, request } = setup();
    const lock = heldLock(repo, "t-lock");
    // Longer than git itself waits for a lock, and less than the waits between the tries add up to.
    setTimeout(() => rmSync(lock), 400);
    const made = await provider().prepare(request("t-lock"));
    expect(gitIn(made.cwd, "symbolic-ref", "HEAD")).toBe(
      "refs/heads/ofs/t-lock",
    );
  });

  it("names git's own message when the lock is held past the bound", async () => {
    const { repo, provider, request } = setup();
    heldLock(repo, "t-lock");
    await expect(provider().prepare(request("t-lock"))).rejects.toThrow(
      /could not add a worktree of example\/demo-app for the task: fatal: .*Unable to create '.*t-lock\.lock': File exists/,
    );
  });

  it("tries again when it met a half-written worktree, on the branch the failed try made", async () => {
    const { repo, provider, request } = setup();
    const half = halfWritten(repo);
    const branch = join(repo, ".git", "refs", "heads", "ofs", "t-half");
    const preparing = provider().prepare(request("t-half"));
    // The first try makes the branch and then fails on the folder, which is whole a moment later.
    await expect.poll(() => existsSync(branch), { interval: 5 }).toBe(true);
    await new Promise((done) => setTimeout(done, 100));
    rmSync(half, { recursive: true });
    const made = await preparing;
    expect(gitIn(made.cwd, "symbolic-ref", "HEAD")).toBe(
      "refs/heads/ofs/t-half",
    );
  });

  it("continues a preparation that failed after the branch and before the worktree", async () => {
    const { repo, provider, request } = setup();
    const base = gitIn(repo, "rev-parse", "HEAD");
    const half = halfWritten(repo);
    await expect(provider().prepare(request("t-half"))).rejects.toThrow(
      /failed to read .*commondir/,
    );
    expect(gitIn(repo, "rev-parse", "refs/heads/ofs/t-half")).toBe(base);
    rmSync(half, { recursive: true });
    // The default branch moves on; the task keeps the base it was given.
    gitIn(repo, "commit", "-q", "--allow-empty", "-m", "later");
    const made = await provider().prepare(request("t-half"));
    expect(made.baseCommit).toBe(base);
    expect(gitIn(made.cwd, "rev-parse", "HEAD")).toBe(base);
  });

  it("asks for the arguments again before a new try", async () => {
    const git = scripted([HALF_WRITTEN, OK]);
    let n = 0;
    const args = () => [`try-${(n += 1)}`];
    expect(await worktreeCommand(setup().repo, args, git.run)).toEqual(OK);
    expect(git.asked).toEqual([["try-1"], ["try-2"]]);
  });

  it.each([
    "fatal: invalid reference: ofs/x",
    "fatal: cannot lock ref 'refs/heads/ofs/x': 'refs/heads/ofs' exists; cannot create 'refs/heads/ofs/x'",
    "fatal: could not create leading directories of 'x/.git': Permission denied",
  ])("does not try again after: %s", async (stderr) => {
    const refused = { code: 128, stdout: "", stderr };
    const git = scripted([refused]);
    expect(await worktreeCommand(setup().repo, () => [], git.run)).toEqual(
      refused,
    );
    expect(git.asked).toHaveLength(1);
  });

  it.each([
    "error: could not lock config file .git/config: File exists",
    "fatal: Unable to create '/r/.git/packed-refs.lock': File exists.",
  ])("tries again after: %s", async (stderr) => {
    const git = scripted([{ code: 128, stdout: "", stderr }, OK]);
    expect(await worktreeCommand(setup().repo, () => [], git.run)).toEqual(OK);
    expect(git.asked).toHaveLength(2);
  });
});
