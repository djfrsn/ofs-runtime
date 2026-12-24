/**
 * Lock files a killed git left (`src/registry/git-locks.ts`, D-dead-lock-1 to D-dead-lock-5): a
 * dead one is removed, one that a live git holds never is, and one that cannot be told apart ends
 * the step with a reason. git is real, and so are the processes that hold a lock.
 */
import {
  existsSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { withCheckout } from "../../src/proof/checkout.js";
import { LockHeldError } from "../../src/exec/errors.js";
import { factoryPaths } from "../../src/exec/home.js";
import { git, UNTRANSLATED } from "../../src/registry/git.js";
import type { LockAsk } from "../../src/registry/git-lock-types.js";
import { throughLocks } from "../../src/registry/git-locks.js";
import { GitWorktreeWorkspaces } from "../../src/registry/worktrees.js";
import { BESIDE } from "../helpers/beside.js";
import { gitIn, makeRepo, useTemp } from "./helpers.js";
import {
  age,
  asking,
  FAST,
  holdIndex,
  HOUR,
  indexLock,
  leaveLock,
  NOBODY,
  only,
  SHOWS_HOLDERS,
  watched,
} from "./lock-kit.js";

// The tests run beside each other: most of their time is spent waiting for programs.
const temp = useTemp("file");
const MINUTE = 60_000;

/** A checkout with the worktrees of tasks in it, as the runtime makes them. */
function setup() {
  const home = temp("home");
  const repo = makeRepo(
    join(temp("repo"), "demo-app"),
    "https://github.com/example/demo-app.git",
  );
  const paths = factoryPaths(
    { name: "lock-factory", root: join(home, "f") },
    { OFS_HOME: home },
  );
  const provider = new GitWorktreeWorkspaces({ checkoutFor: () => repo });
  const request = (taskId: string, locks?: LockAsk) => ({
    paths,
    repositories: [{ owner: "example", name: "demo-app" }],
    taskId,
    request: "x",
    ...(locks && { locks }),
  });
  return {
    repo,
    provider,
    request,
    commit: (taskId: string, locks: LockAsk) =>
      provider.commit({ ...request(taskId, locks), message: "the work" }),
  };
}

/** A task's worktree with work in it that is not committed. */
async function withWork() {
  const s = setup();
  const { cwd } = await s.provider.prepare(s.request("t-lock"));
  writeFileSync(join(cwd, "README.md"), "changed\n");
  writeFileSync(join(cwd, "new.txt"), "new\n");
  return { ...s, cwd };
}

const subjects = (dir: string) => gitIn(dir, "log", "--format=%s").split("\n");

/** A log that no longer takes the event: another runner has the task. */
const loseLease = () => {
  throw new Error("lost the lease");
};

describe("the index lock of a task's own worktree", BESIDE, () => {
  it("is removed when it is dead, and the work is committed once", async () => {
    const { cwd, commit } = await withWork();
    const file = leaveLock(indexLock(cwd), MINUTE);
    const locks = asking({ holders: NOBODY });
    const made = await commit("t-lock", locks);
    expect(made.map((c) => c.paths)).toEqual([["README.md", "new.txt"]]);
    expect(locks.removed).toMatchObject([{ file, rule: "own" }]);
    expect(locks.removed[0]?.ageMs).toBeGreaterThanOrEqual(MINUTE);
    expect(locks.removed[0]?.reason).toContain(
      "no git command runs in the task's worktree",
    );
    expect(existsSync(file)).toBe(false);
    expect(subjects(cwd)).toEqual(["the work", "initial"]);
    expect(await commit("t-lock", locks)).toEqual([]);
  });

  it("is left alone while it is fresh, and removed once it has been quiet", async () => {
    const { cwd, commit } = await withWork();
    leaveLock(indexLock(cwd));
    const times = { ...FAST, ownQuietMs: 200, waitMs: 10_000 };
    const locks = asking({ holders: NOBODY, times });
    expect(await commit("t-lock", locks)).toHaveLength(1);
    expect(locks.removed[0]?.ageMs).toBeGreaterThanOrEqual(200);
  });

  it.runIf(SHOWS_HOLDERS)(
    "is waited for while a running git holds it, however old it looks",
    async () => {
      const { cwd, commit } = await withWork();
      const held = await holdIndex(cwd, temp("editor"));
      age(indexLock(cwd), MINUTE);
      const { looks, third, holders } = watched(only(held.pid));
      const locks = asking({ holders, times: { ...FAST, waitMs: MINUTE } });
      const committing = commit("t-lock", locks);
      // The third look itself and not a time, which a loaded machine lets pass before the first.
      // It has no limit of its own: the commit gives up after `waitMs`, and that is the failure.
      await Promise.race([third, committing]);
      expect(looks.length).toBeGreaterThan(2);
      expect(looks.every((pids) => pids.includes(held.pid))).toBe(true);
      expect(existsSync(indexLock(cwd))).toBe(true);
      await held.release();
      // The person's commit took the tracked file; the runtime's holds the rest, and nothing twice.
      expect((await committing).map((c) => c.paths)).toEqual([["new.txt"]]);
      expect(subjects(cwd)).toEqual(["the work", "by hand", "initial"]);
      expect(gitIn(cwd, "status", "--porcelain")).toBe("");
      expect(locks.removed).toEqual([]);
    },
  );

  it.runIf(SHOWS_HOLDERS)(
    "is dead once the git that held it was killed, though a git runs in another worktree",
    async () => {
      const { cwd, commit, provider, request } = await withWork();
      const other = await provider.prepare(request("t-other"));
      const elsewhere = await holdIndex(other.cwd, temp("elsewhere"));
      const held = await holdIndex(cwd, temp("editor"));
      await held.kill();
      const file = indexLock(cwd);
      expect(existsSync(file)).toBe(true);
      age(file, MINUTE);
      const locks = asking({ holders: only(held.pid, elsewhere.pid) });
      expect(await commit("t-lock", locks)).toHaveLength(1);
      expect(locks.removed).toMatchObject([{ file, rule: "own" }]);
      expect(existsSync(indexLock(other.cwd))).toBe(true);
      await elsewhere.release();
    },
  );

  it("is left alone when a process has it open", async () => {
    const { cwd, commit } = await withWork();
    const file = leaveLock(indexLock(cwd), MINUTE);
    const locks = asking({ holders: { ...NOBODY, openers: async () => [42] } });
    await expect(commit("t-lock", locks)).rejects.toThrow(
      "a process has it open (42)",
    );
    expect(existsSync(file)).toBe(true);
  });

  it("ends the step in its time with the file, its age and what to do", async () => {
    const { cwd, commit } = await withWork();
    const file = leaveLock(indexLock(cwd), 2 * MINUTE);
    const unknown = { ...NOBODY, gits: async () => undefined };
    const locks = asking({ holders: unknown });
    const began = Date.now();
    const error = await commit("t-lock", locks).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(LockHeldError);
    const said = String(error);
    expect(said).toContain(`git is locked by ${file}, last changed `);
    const ago = Number(/last changed (\d+) s ago/.exec(said)?.[1]);
    expect(ago).toBeGreaterThanOrEqual(120);
    expect(said).toContain(
      "did not remove it: this system does not show the runtime who holds it",
    );
    expect(said).toContain("delete that file if it is still there");
    expect(said).toContain("ofs retry");
    expect(Date.now() - began).toBeGreaterThanOrEqual(FAST.waitMs);
    expect(existsSync(file)).toBe(true);
    expect(locks.removed).toEqual([]);
    expect(readFileSync(join(cwd, "new.txt"), "utf8")).toBe("new\n");
  });

  it("stays when its removal cannot be written to the task's log", async () => {
    const { cwd, commit } = await withWork();
    const file = leaveLock(indexLock(cwd), MINUTE);
    const locks = { ...asking({ holders: NOBODY }), removing: loseLease };
    await expect(commit("t-lock", locks)).rejects.toThrow("lost the lease");
    expect(existsSync(file)).toBe(true);
  });

  it("stops being waited for when the run is stopped", async () => {
    const { cwd, commit } = await withWork();
    leaveLock(indexLock(cwd));
    const stop = new AbortController();
    const times = { ...FAST, ownQuietMs: HOUR, waitMs: MINUTE };
    const locks = asking({ holders: NOBODY, times, signal: stop.signal });
    const committing = commit("t-lock", locks);
    setTimeout(() => stop.abort(), 50);
    await expect(committing).rejects.toThrow(/abort/i);
  });
});

describe("the guard of a turn that may not change files", BESIDE, () => {
  it("records and puts back a worktree through a dead lock", async () => {
    const { cwd, provider, request } = await withWork();
    const locks = asking({ holders: NOBODY });
    const ask = request("t-lock", locks);
    leaveLock(indexLock(cwd), MINUTE);
    const before = await provider.snapshot(ask);
    expect(before[0]?.index).toBeDefined();
    writeFileSync(join(cwd, "new.txt"), "the reviewer's\n");
    leaveLock(indexLock(cwd), MINUTE);
    expect((await provider.changes(ask, before))[0]?.files).toEqual([
      "new.txt",
    ]);
    leaveLock(indexLock(cwd), MINUTE);
    await provider.restore(ask, before);
    expect(readFileSync(join(cwd, "new.txt"), "utf8")).toBe("new\n");
    expect(locks.removed.map((r) => r.rule)).toEqual(["own", "own", "own"]);
  });
});

describe("a merge whose commit was killed at its end", BESIDE, () => {
  it("is not committed a second time", async () => {
    const { cwd, repo, commit } = await withWork();
    gitIn(repo, "commit", "-q", "--allow-empty", "-m", "theirs");
    const theirs = gitIn(repo, "rev-parse", "HEAD");
    await commit("t-lock", asking());
    gitIn(cwd, "merge", "-q", "--no-ff", "-m", "merged", theirs);
    const merged = gitIn(cwd, "rev-parse", "HEAD");
    // git moves the branch first, and then removes MERGE_HEAD and gives back the index.
    const gitDir = gitIn(cwd, "rev-parse", "--absolute-git-dir");
    writeFileSync(join(gitDir, "MERGE_HEAD"), `${theirs}\n`);
    leaveLock(indexLock(cwd), MINUTE);
    const locks = asking({ holders: NOBODY });
    expect(await commit("t-lock", locks)).toEqual([]);
    expect(gitIn(cwd, "rev-parse", "HEAD")).toBe(merged);
    expect(existsSync(join(gitDir, "MERGE_HEAD"))).toBe(false);
  });
});

/** The other locks, each with a command that needs it. */
const SHARED: [name: string, lock: string, args: string[]][] = [
  ["a branch", "refs/heads/topic.lock", ["branch", "topic"]],
  ["the config", "config.lock", ["config", "demo.key", "1"]],
  ["the packed refs", "packed-refs.lock", ["pack-refs", "--all"]],
  ["HEAD", "HEAD.lock", ["symbolic-ref", "HEAD", "refs/heads/topic"]],
];

/** Runs a command in the checkout itself, as `git worktree add` is. */
const run = (repo: string, args: string[], locks: LockAsk) =>
  throughLocks({ dir: repo, own: false }, locks, () =>
    git(repo, args, undefined, UNTRANSLATED),
  );

describe("a lock of the checkout that several tasks share", BESIDE, () => {
  it.each(SHARED)("is removed when dead: %s", async (_name, lock, args) => {
    const { repo } = setup();
    const file = leaveLock(join(repo, ".git", lock), MINUTE);
    const locks = asking({ holders: NOBODY });
    expect(await run(repo, args, locks)).toMatchObject({ code: 0 });
    expect(locks.removed).toMatchObject([{ file, rule: "shared" }]);
    expect(locks.removed[0]?.reason).toContain(
      "no git command runs in the repository",
    );
  });

  it("must have been quiet for longer than a task's own index lock", async () => {
    const { repo } = setup();
    // Long past the one limit and far from the other, however slow the machine is.
    const file = leaveLock(join(repo, ".git", "config.lock"), MINUTE);
    const times = { ...FAST, sharedQuietMs: HOUR };
    const locks = asking({ holders: NOBODY, times });
    await expect(run(repo, ["config", "a.b", "1"], locks)).rejects.toThrow(
      "it is only removed when it has not changed for 3600 s",
    );
    expect(existsSync(file)).toBe(true);
  });

  it.runIf(SHOWS_HOLDERS)(
    "is not removed while a git runs in any worktree of the repository",
    async () => {
      const { repo, provider, request } = setup();
      const other = await provider.prepare(request("t-other"));
      const held = await holdIndex(other.cwd, temp("editor"));
      const file = leaveLock(
        join(repo, ".git", "refs", "heads", "ofs", "t-new.lock"),
        MINUTE,
      );
      const locks = asking();
      const refused = provider.prepare(request("t-new", locks));
      await expect(refused).rejects.toThrow(LockHeldError);
      await expect(refused).rejects.toThrow(
        /a git command that may hold it still runs \(process .*\)/,
      );
      await expect(refused).rejects.toThrow(String(held.pid));
      expect(existsSync(file)).toBe(true);
      expect(locks.removed).toEqual([]);
      await held.release();
      // The same preparation, once nobody is there.
      const again = asking({ holders: NOBODY });
      const made = await provider.prepare(request("t-new", again));
      expect(gitIn(made.cwd, "symbolic-ref", "HEAD")).toBe(
        "refs/heads/ofs/t-new",
      );
      expect(again.removed).toMatchObject([{ file, rule: "shared" }]);
    },
  );

  it("ends the step in its time when locks keep coming back", async () => {
    const { repo } = setup();
    const file = join(repo, ".git", "config.lock");
    const stderr = `fatal: Unable to create '${file}': File exists.`;
    const place = { dir: repo, own: false };
    const meeting = throughLocks(place, asking(), async () => {
      await new Promise((done) => setTimeout(done, 10));
      return { code: 128, stderr };
    });
    await expect(meeting).rejects.toThrow(LockHeldError);
    await expect(meeting).rejects.toThrow(`the last one ${file}, which is`);
    await expect(meeting).rejects.toThrow("ofs retry");
  });

  it("is not removed while a git runs in a folder that is not known", async () => {
    const { repo } = setup();
    leaveLock(join(repo, ".git", "config.lock"), MINUTE);
    const other = setup().repo;
    for (const [gits, held] of [
      [[{ pid: 7 }], true],
      [[{ pid: 7, cwd: temp("nowhere") }], true],
      [[{ pid: 7, cwd: other }], false],
    ] as const) {
      const holders = { ...NOBODY, gits: async () => [...gits] };
      const running = run(repo, ["config", "a.b", "1"], asking({ holders }));
      if (held) await expect(running).rejects.toThrow("(process 7)");
      else expect(await running).toMatchObject({ code: 0 });
    }
  });

  it.runIf(SHOWS_HOLDERS)("is not removed when it is a link", async () => {
    const { repo } = setup();
    const target = join(temp("target"), "file");
    writeFileSync(target, "kept\n");
    symlinkSync(target, join(repo, ".git", "config.lock"));
    const locks = asking({ holders: NOBODY });
    await expect(run(repo, ["config", "a.b", "1"], locks)).rejects.toThrow(
      "it is not a lock file the runtime knows",
    );
    expect(readFileSync(target, "utf8")).toBe("kept\n");
  });
});

/** What a `git worktree add` killed before it wrote any file leaves, from early to late. */
const EARLY: [state: string, gone: string[], dotGit: boolean][] = [
  ["an empty folder", ["gitdir", "commondir", "HEAD"], false],
  ["an empty folder that git knows", ["commondir", "HEAD"], false],
  ["only a .git file", ["commondir", "HEAD"], true],
  ["a worktree without a commit", ["HEAD"], true],
  ["a worktree without files", [], true],
];

/** The worktree of `t-early` as such a command leaves it, its git directory without `gone`. */
async function killedEarly(gone: string[], dotGit: boolean) {
  const s = setup();
  const { cwd } = await s.provider.prepare(s.request("t-early"));
  const gitDir = gitIn(cwd, "rev-parse", "--absolute-git-dir");
  const mark = join(gitDir, "locked");
  writeFileSync(mark, "initializing\n");
  for (const name of ["index", ...gone]) rmSync(join(gitDir, name));
  rmSync(join(cwd, "README.md"));
  if (!dotGit) rmSync(join(cwd, ".git"));
  return { ...s, cwd, mark };
}

describe("a task that goes on after its runner was killed", BESIDE, () => {
  it("has the dead locks of its worktree removed before its agent works", async () => {
    const { cwd, provider, request } = await withWork();
    const file = leaveLock(indexLock(cwd), 2 * HOUR);
    const times = { ...FAST, ownQuietMs: HOUR };
    const locks = asking({ holders: NOBODY, times });
    await provider.prepare(request("t-lock", locks));
    expect(locks.removed).toMatchObject([{ file, rule: "own" }]);
    // One that may be live is not waited for here: the command that needs it does that.
    leaveLock(file);
    await provider.prepare(request("t-lock", locks));
    expect(existsSync(file)).toBe(true);
    expect(locks.removed).toHaveLength(1);
  });

  it("gets the files of a worktree whose git worktree add was killed", async () => {
    const { repo, provider, request, commit } = setup();
    writeFileSync(join(repo, "first.txt"), "first\n");
    gitIn(repo, "add", "first.txt");
    gitIn(repo, "commit", "-q", "-m", "a second file");
    const { cwd } = await provider.prepare(request("t-half"));
    // As `add` leaves it: registered and marked, a part of the files, no index and its lock.
    const gitDir = gitIn(cwd, "rev-parse", "--absolute-git-dir");
    const mark = join(gitDir, "locked");
    writeFileSync(mark, "initializing\n");
    rmSync(join(gitDir, "index"));
    rmSync(join(cwd, "README.md"));
    leaveLock(join(gitDir, "index.lock"), MINUTE);
    const locks = asking({ holders: NOBODY });
    await provider.prepare(request("t-half", locks));
    expect(readFileSync(join(cwd, "README.md"), "utf8")).toBe(
      "# test repository\n",
    );
    expect(gitIn(cwd, "status", "--porcelain")).toBe("");
    expect(locks.removed.map((r) => [r.rule, r.file])).toEqual([
      ["own", join(gitDir, "index.lock")],
      ["unfinished", mark],
    ]);
    expect(await commit("t-half", locks)).toEqual([]);
    expect(gitIn(repo, "rev-parse", "ofs/t-half")).toBe(
      gitIn(repo, "rev-parse", "HEAD"),
    );
    // Nothing is left to mend the second time.
    await provider.prepare(request("t-half", locks));
    expect(locks.removed).toHaveLength(2);
  });

  it.each(EARLY)(
    "gets its worktree made again when the add left %s",
    async (_state, gone, dotGit) => {
      const s = await killedEarly(gone, dotGit);
      const locks = asking({ holders: NOBODY });
      await s.provider.prepare(s.request("t-early", locks));
      expect(gitIn(s.cwd, "symbolic-ref", "HEAD")).toBe(
        "refs/heads/ofs/t-early",
      );
      expect(gitIn(s.cwd, "status", "--porcelain")).toBe("");
      expect(existsSync(join(s.cwd, "README.md"))).toBe(true);
      const known = !gone.includes("gitdir");
      expect(locks.removed.map((r) => [r.rule, r.file])).toEqual(
        known ? [["unfinished", s.mark]] : [],
      );
      await s.provider.prepare(s.request("t-early", locks));
      expect(locks.removed).toHaveLength(known ? 1 : 0);
    },
  );

  it("does not get its worktree made again while a git may still be making it", async () => {
    const s = await killedEarly(["commondir", "HEAD"], true);
    const gits = async () => [{ pid: 7, cwd: s.repo }];
    const locks = asking({ holders: { ...NOBODY, gits } });
    const refused = s.provider.prepare(s.request("t-early", locks));
    await expect(refused).rejects.toThrow(LockHeldError);
    await expect(refused).rejects.toThrow("(process 7)");
    expect(existsSync(join(s.cwd, ".git"))).toBe(true);
    expect(existsSync(s.mark)).toBe(true);
    expect(locks.removed).toEqual([]);
  });

  it("does not get its files written while a git may still be writing them", async () => {
    const s = await killedEarly([], true);
    writeFileSync(join(s.cwd, "README.md"), "half");
    const gits = async () => [{ pid: 7, cwd: s.repo }];
    const locks = asking({ holders: { ...NOBODY, gits } });
    const refused = s.provider.prepare(s.request("t-early", locks));
    await expect(refused).rejects.toThrow(LockHeldError);
    await expect(refused).rejects.toThrow("(process 7)");
    expect(readFileSync(join(s.cwd, "README.md"), "utf8")).toBe("half");
    expect(existsSync(s.mark)).toBe(true);
    expect(locks.removed).toEqual([]);
  });

  it("keeps a folder that has files and is no worktree", async () => {
    const s = await killedEarly(["commondir", "HEAD"], true);
    writeFileSync(join(s.cwd, "mine.txt"), "mine\n");
    const locks = asking({ holders: NOBODY });
    await expect(
      s.provider.prepare(s.request("t-early", locks)),
    ).rejects.toThrow("exists but is not a git worktree");
    expect(readFileSync(join(s.cwd, "mine.txt"), "utf8")).toBe("mine\n");
  });

  it("makes the checkout of a proof again when its git worktree add was killed", async () => {
    const { repo } = setup();
    const head = gitIn(repo, "rev-parse", "HEAD");
    const path = join(temp("proof"), "head");
    gitIn(repo, "worktree", "add", "-q", "--detach", path, head);
    const mark = join(repo, ".git", "worktrees", "head", "locked");
    writeFileSync(mark, "initializing\n");
    const read = () =>
      withCheckout(repo, head, path, async (dir) =>
        existsSync(join(dir, "README.md")),
      );
    expect(await read()).toBe(true);
    // And when only the registration is left.
    gitIn(repo, "worktree", "add", "-q", "--detach", path, head);
    writeFileSync(mark, "initializing\n");
    rmSync(path, { recursive: true });
    expect(await read()).toBe(true);
  });
});
