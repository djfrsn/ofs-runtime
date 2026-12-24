/**
 * A task whose runner was killed with a git command of its own at work (docs/execution.md, "Git
 * locks"): the next runner removes the dead lock, says so in the task's log and goes on; a lock
 * that cannot be told to be dead fails the task with a reason. The agent is the scripted one, git
 * is real, and so is the git command that is killed.
 */
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SimulatedCrash } from "../../src/exec/errors.js";
import { Executor, type ExecutorOptions } from "../../src/exec/executor.js";
import { FakeAgent, reply, scriptTable } from "../../src/exec/fake-agent.js";
import { retryTask } from "../../src/exec/interventions.js";
import { renderLogText } from "../../src/exec/log.js";
import { Store } from "../../src/exec/store.js";
import type {
  CommitRequest,
  WorkspaceCommit,
} from "../../src/exec/workspace.js";
import type { Holders } from "../../src/registry/git-holders.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { gitIn, makeRepo, useTemp } from "../runtime/helpers.js";
import {
  age,
  FAST,
  holdIndex,
  indexLock,
  leaveLock,
  NOBODY,
  only,
  SHOWS_HOLDERS,
} from "../runtime/lock-kit.js";
import { makeFactory, useTempHome } from "./helpers.js";

const temp = useTemp();
const ctx = useTempHome();
const MINUTE = 60_000;

/** One stage that changes a file, and the runtime's commit of it. */
function factory() {
  const effective = makeFactory({
    name: "locked",
    root: join(ctx.home, "factory"),
    workers: { foreman: { role: "foreman" }, maker: {} },
    blueprint: {
      worker: "foreman",
      start: "change",
      stages: {
        change: { worker: "maker", prompt: "Change it.", to: "end" },
      },
    },
  });
  effective.repositories = [{ owner: "example-test", name: "app" }];
  return effective;
}

type Death = (commit: () => Promise<WorkspaceCommit[]>) => Promise<void>;

/** A runner that is killed at its first commit; `die` is what goes on in the worktree then. */
class DyingWorkspaces extends GitWorktreeWorkspaces {
  private readonly die: Death;

  constructor(repo: string, die: Death) {
    super({ checkoutFor: () => repo });
    this.die = die;
  }

  override async commit(request: CommitRequest): Promise<WorkspaceCommit[]> {
    await this.die(() => super.commit(request));
    throw new SimulatedCrash("killed while git worked");
  }
}

function setup() {
  const repo = makeRepo(
    join(temp("repo"), "app"),
    "https://github.com/example-test/app.git",
  );
  const effective = factory();
  // The second runner comes after the lease of the first has run out.
  let later = 0;
  const store = Store.open(effective, { now: () => Date.now() + later });
  const agent = new FakeAgent(
    scriptTable([
      {
        kind: "stage",
        reply: reply.done({ summary: "x" }, { files: { "new.txt": "new\n" } }),
      },
    ]),
    { sessions: store.sessions },
  );
  const executor = (options: Partial<ExecutorOptions> = {}) =>
    new Executor({
      factory: effective,
      store,
      driver: agent,
      workspaces: new GitWorktreeWorkspaces({ checkoutFor: () => repo }),
      ...options,
    });
  const task = executor().createTask("Add new.txt.");
  const worktree = join(store.paths.workspaces, task.id, "app");
  return {
    repo,
    store,
    executor,
    taskId: task.id,
    worktree,
    /** Workspaces whose locks are judged by what `holders` says of the processes. */
    seeing: (holders: Holders) => {
      const workspaces = new GitWorktreeWorkspaces({ checkoutFor: () => repo });
      const prepare = workspaces.prepare.bind(workspaces);
      workspaces.prepare = (request) => {
        if (request.locks) request.locks.holders = holders;
        return prepare(request);
      };
      return workspaces;
    },
    /** Every runner lease of now has run out. */
    leaseEnds: () => {
      later += 10 * MINUTE;
    },
    /** The commits of the task's branch over the one it was cut from. */
    commits: () =>
      gitIn(repo, "log", "--format=%s", `main..ofs/${task.id}`)
        .split("\n")
        .filter((line) => line !== ""),
  };
}

describe("a runner that was killed while its git worked", () => {
  it.runIf(SHOWS_HOLDERS).each([
    ["before the commit was made", false],
    ["after the commit was made", true],
  ])("%s: the next one commits the work once and goes on", async (_, made) => {
    const s = setup();
    let killed = 0;
    const dying = new DyingWorkspaces(s.repo, async (commit) => {
      if (made) await commit();
      const git = await holdIndex(s.worktree, temp("editor"));
      killed = git.pid;
      await git.kill();
      age(indexLock(s.worktree), MINUTE);
    });
    await expect(
      s.executor({ workspaces: dying }).run(s.taskId),
    ).rejects.toThrow("killed while git worked");
    const file = indexLock(s.worktree);
    expect(existsSync(file)).toBe(true);
    s.leaseEnds();

    const workspaces = s.seeing(only(killed));
    const outcome = await s.executor({ workspaces }).run(s.taskId);
    expect(outcome.status).toBe("completed");
    expect(s.commits()).toEqual([`ofs: change (task ${s.taskId})`]);
    expect(gitIn(s.worktree, "show", "HEAD:new.txt")).toBe("new");
    expect(gitIn(s.worktree, "status", "--porcelain")).toBe("");
    const events = s.store.events(s.taskId);
    expect(
      events.flatMap((e) =>
        e.type === "workspace.lock_removed" ? [e.payload] : [],
      ),
    ).toMatchObject([{ file, rule: "own" }]);
    expect(renderLogText(events)).toContain(
      `git lock removed: ${file} (no git command runs in the task's worktree, no process has the file open, and it had not changed for `,
    );
    // The turn was committed before the kill, so the agent was not asked again.
    expect(events.filter((e) => e.type === "turn.completed")).toHaveLength(1);
  });
});

describe("a dead lock that a git without a folder keeps at the first look", () => {
  it.each([
    ["is removed, with its event, when that git is gone at the second", 1],
    ["stays when that git stays, and the task goes on", Infinity],
  ])("%s", async (_, looksWithGit) => {
    const s = setup();
    const dying = new DyingWorkspaces(s.repo, async (commit) => {
      await commit();
      leaveLock(indexLock(s.worktree), MINUTE);
    });
    await expect(
      s.executor({ workspaces: dying }).run(s.taskId),
    ).rejects.toThrow("killed while git worked");
    s.leaseEnds();

    let looks = 0;
    const gits = async () => {
      looks += 1;
      return looks <= looksWithGit ? [{ pid: 7 }] : [];
    };
    const workspaces = s.seeing({ ...NOBODY, gits });
    const executor = s.executor({ workspaces, lockTimes: FAST });
    expect((await executor.run(s.taskId)).status).toBe("completed");
    const file = indexLock(s.worktree);
    const removed = s.store
      .events(s.taskId)
      .flatMap((e) =>
        e.type === "workspace.lock_removed" ? [e.payload.file] : [],
      );
    expect(removed).toEqual(looksWithGit === 1 ? [file] : []);
    expect(existsSync(file)).toBe(looksWithGit !== 1);
    expect(looks).toBeGreaterThan(1);
  });
});

describe("a lock that cannot be told to be dead", () => {
  it("fails the task in its time, and ofs retry goes on with the work", async () => {
    const s = setup();
    // It never counts as quiet, so nothing tells whether it is dead, on any system.
    const lockTimes = { ...FAST, ownQuietMs: 60 * MINUTE };
    const workspaces = new GitWorktreeWorkspaces({ checkoutFor: () => s.repo });
    const commit = workspaces.commit.bind(workspaces);
    let file = "";
    workspaces.commit = (request) => {
      if (file === "") file = leaveLock(indexLock(s.worktree), MINUTE);
      return commit(request);
    };
    const executor = s.executor({ workspaces, lockTimes });
    await expect(executor.run(s.taskId)).rejects.toThrow(file);

    const failed = executor.outcome(s.taskId);
    expect(failed.status).toBe("failed");
    const ago = /last changed (\d+) s ago/.exec(failed.failureReason ?? "");
    expect(Number(ago?.[1])).toBeGreaterThanOrEqual(60);
    expect(failed.failureReason).toContain(file);
    expect(failed.failureReason).toContain("delete that file");
    // It is not tried again by itself, and nothing was removed or committed.
    expect((await executor.run(s.taskId)).status).toBe("failed");
    expect(existsSync(file)).toBe(true);
    expect(s.commits()).toEqual([]);
    expect(
      s.store
        .events(s.taskId)
        .filter((e) => e.type === "workspace.lock_removed"),
    ).toEqual([]);

    rmSync(file);
    retryTask(s.store, s.taskId, { by: "human", channel: "cli" });
    expect((await executor.run(s.taskId)).status).toBe("completed");
    expect(s.commits()).toHaveLength(1);
  });
});
