/**
 * What `src/registry/git-files.ts` reads from git's files, held against git itself on real
 * repositories: every answer it gives is the one `git rev-parse` gives, and where it gives none
 * the callers ask git. Also the working tree's record, which is read in one `git status`.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { headCommit } from "../../src/exec/workspace.js";
import {
  hasLooseCommit,
  isPlainRef,
  readRef,
  repositoryAt,
} from "../../src/registry/git-files.js";
import { realPath, refId, workTreeRoot } from "../../src/registry/git.js";
import { worktreeRecord } from "../../src/registry/worktree-state.js";
import { gitIn, makeRepo, useTemp } from "./helpers.js";

const temp = useTemp();

afterEach(() => {
  vi.unstubAllEnvs();
});

function repository(): string {
  return makeRepo(join(temp("files"), "app"), "https://example.com/a/app.git");
}

/** What git prints for `args`, or undefined when it fails. */
function asked(dir: string, ...args: string[]): string | undefined {
  const run = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
  return run.status === 0 ? run.stdout.trim() : undefined;
}

const NAMES = [
  "HEAD",
  "MERGE_HEAD",
  "refs/heads/main",
  "refs/heads/ofs/side",
  "refs/heads/none",
  "refs/remotes/origin/HEAD",
];

/** Every ref above, read from the files of `dir` without asking git, is what git says it is. */
function expectSameAsGit(dir: string): void {
  for (const name of NAMES) {
    const read = readRef(dir, name);
    expect(read, `${name} is read from the files`).toBeDefined();
    expect([name, read?.id]).toEqual([
      name,
      asked(dir, "rev-parse", "--verify", "--quiet", name),
    ]);
    expect([name, read?.target]).toEqual([
      name,
      asked(dir, "symbolic-ref", "--quiet", name),
    ]);
  }
  const repo = repositoryAt(dir);
  if (repo === undefined || repo === "none")
    throw new Error(`no repository was found at ${dir}`);
  const common = asked(
    dir,
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  );
  expect(realPath(repo.commonDir)).toBe(realPath(common ?? ""));
  expect(repo.top).toBe(
    realPath(asked(dir, "rev-parse", "--show-toplevel") ?? ""),
  );
  expect(repo.prefix).toBe(asked(dir, "rev-parse", "--show-prefix"));
}

/** Two branches with a commit of their own, `main` checked out. */
function branched(): string {
  const dir = repository();
  gitIn(dir, "checkout", "-q", "-b", "ofs/side");
  gitIn(dir, "commit", "-q", "--allow-empty", "-m", "side");
  gitIn(dir, "checkout", "-q", "main");
  gitIn(dir, "commit", "-q", "--allow-empty", "-m", "main");
  return dir;
}

describe("refs read from git's files are what git says", () => {
  it("on a branch, and from a folder below the top", () => {
    const dir = branched();
    expectSameAsGit(dir);
    mkdirSync(join(dir, "a", "b"), { recursive: true });
    expectSameAsGit(join(dir, "a", "b"));
  });

  it("in detached HEAD", () => {
    const dir = branched();
    gitIn(dir, "checkout", "-q", "--detach", "ofs/side");
    expectSameAsGit(dir);
  });

  it("on a branch with no commit", () => {
    const dir = branched();
    gitIn(dir, "symbolic-ref", "HEAD", "refs/heads/unborn");
    expectSameAsGit(dir);
  });

  it("in a linked worktree, whose HEAD and merge are its own", () => {
    const dir = branched();
    const linked = join(temp("linked"), "side");
    gitIn(dir, "worktree", "add", "-q", linked, "ofs/side");
    gitIn(linked, "merge", "-q", "--no-commit", "--no-ff", "main");
    expectSameAsGit(linked);
    expectSameAsGit(dir);
    expect(readRef(linked, "MERGE_HEAD")?.id).toBe(
      gitIn(dir, "rev-parse", "main"),
    );
    expect(readRef(dir, "MERGE_HEAD")).toEqual({});
  });

  it("during a merge", () => {
    const dir = branched();
    gitIn(dir, "merge", "-q", "--no-commit", "--no-ff", "ofs/side");
    expect(readRef(dir, "MERGE_HEAD")?.id).toBeDefined();
    expectSameAsGit(dir);
  });

  it("with packed refs, and with one written after the packing", () => {
    const dir = branched();
    gitIn(dir, "tag", "-a", "-m", "a tag with a peeled line", "v1");
    gitIn(dir, "pack-refs", "--all");
    expectSameAsGit(dir);
    gitIn(dir, "commit", "-q", "--allow-empty", "-m", "after");
    expectSameAsGit(dir);
  });

  it("with a symbolic remote branch, and one that points nowhere", () => {
    const dir = branched();
    const head = "refs/remotes/origin/HEAD";
    gitIn(dir, "symbolic-ref", head, "refs/remotes/origin/main");
    expectSameAsGit(dir);
    gitIn(dir, "update-ref", "refs/remotes/origin/main", "ofs/side");
    expectSameAsGit(dir);
  });

  it("with the git directory somewhere else", () => {
    const dir = branched();
    gitIn(dir, "init", "-q", "--separate-git-dir", join(temp("meta"), "git"));
    expectSameAsGit(dir);
  });

  it("and a commit with a file of its own is there; a packed one, a tag and a tree are not said to be", () => {
    const dir = branched();
    const linked = join(temp("linked"), "side");
    gitIn(dir, "worktree", "add", "-q", linked, "ofs/side");
    gitIn(dir, "tag", "-a", "-m", "a tag", "v1");
    const id = (name: string) => gitIn(dir, "rev-parse", name);
    for (const at of [dir, linked]) {
      expect(hasLooseCommit(at, id("main"))).toBe(true);
      expect(hasLooseCommit(at, id("v1"))).toBe(false);
      expect(hasLooseCommit(at, id("main^{tree}"))).toBe(false);
      expect(hasLooseCommit(at, "d".repeat(40))).toBe(false);
    }
    gitIn(dir, "repack", "-q", "-a", "-d");
    expect(hasLooseCommit(dir, id("main"))).toBe(false);
    expect(hasLooseCommit(temp("plain"), id("main"))).toBe(false);
  });

  it("outside a repository, where there is none to find", async () => {
    const dir = temp("plain");
    expect(asked(dir, "rev-parse", "--git-dir")).toBeUndefined();
    expect(repositoryAt(dir)).toBe("none");
    expect(readRef(dir, "HEAD")).toEqual({});
    expect(await workTreeRoot(dir)).toBeUndefined();
    expect(await worktreeRecord(dir)).toEqual({ source: "worktree" });
  });

  it("sees a branch another process moved between two reads", async () => {
    const dir = branched();
    const before = await refId(dir, "refs/heads/main");
    expect(await headCommit(dir)).toBe(before);
    gitIn(dir, "commit", "-q", "--allow-empty", "-m", "moved");
    const after = gitIn(dir, "rev-parse", "main");
    expect(after).not.toBe(before);
    expect(await refId(dir, "refs/heads/main")).toBe(after);
    expect(await headCommit(dir)).toBe(after);
  });
});

describe("what the files do not say for certain is asked of git", () => {
  /** The files give no answer for HEAD, and the runtime's readers still give git's. */
  async function expectAsked(dir: string): Promise<void> {
    expect(readRef(dir, "HEAD")).toBeUndefined();
    const head = asked(dir, "rev-parse", "--verify", "--quiet", "HEAD");
    expect(await refId(dir, "HEAD")).toBe(head);
    expect(await headCommit(dir)).toBe(head ?? null);
    const top = asked(dir, "rev-parse", "--show-toplevel");
    expect(await workTreeRoot(dir)).toBe(
      top === undefined ? undefined : realPath(top),
    );
  }

  it("a repository with an extension, or with another hash", async () => {
    const dir = branched();
    gitIn(dir, "config", "core.repositoryFormatVersion", "1");
    gitIn(dir, "config", "extensions.worktreeConfig", "true");
    await expectAsked(dir);
    const other = temp("sha256");
    gitIn(other, "init", "-q", "--object-format=sha256");
    gitIn(other, "commit", "-q", "--allow-empty", "-m", "first");
    await expectAsked(other);
  });

  it("a work tree set elsewhere, a bare repository, and a format not known", async () => {
    const dir = branched();
    const elsewhere = temp("tree");
    gitIn(dir, "config", "core.worktree", elsewhere);
    await expectAsked(dir);
    gitIn(dir, "config", "--unset", "core.worktree");
    gitIn(dir, "config", "core.bare", "true");
    await expectAsked(dir);
    gitIn(dir, "config", "core.bare", "false");
    expect(readRef(dir, "HEAD")).toBeDefined();
    gitIn(dir, "config", "core.repositoryFormatVersion", "99");
    await expectAsked(dir);
  });

  it("a config that is absent, and a folder of the git directory", async () => {
    const dir = branched();
    await expectAsked(join(dir, ".git"));
    rmSync(join(dir, ".git", "config"));
    await expectAsked(dir);
  });

  it("a git directory with no HEAD, which git passes over for the one above", async () => {
    const outer = branched();
    const inner = makeRepo(
      join(outer, "inner"),
      "https://example.com/a/in.git",
    );
    rmSync(join(inner, ".git", "HEAD"));
    expect(repositoryAt(inner)).toBeUndefined();
    await expectAsked(inner);
    expect(await workTreeRoot(inner)).toBe(outer);
    expect(await headCommit(inner)).toBe(gitIn(outer, "rev-parse", "HEAD"));
  });

  it("a setting on the line of its section, and not a branch named like one", async () => {
    const dir = branched();
    for (const word of ["worktree", "extensions", "bare"])
      gitIn(dir, "config", `branch.fix/${word}-x.remote`, "origin");
    expectSameAsGit(dir);
    const config = join(dir, ".git", "config");
    const text = readFileSync(config, "utf8");
    for (const line of ["[core] bare = true", "[Extensions] worktreeConfig"]) {
      writeFileSync(config, `${text}${line}\n`);
      await expectAsked(dir);
    }
  });

  it("a ref file or packed-refs not in the documented form, and an unusual name", () => {
    const dir = branched();
    writeFileSync(join(dir, ".git", "refs", "heads", "odd"), "not a commit\n");
    expect(readRef(dir, "refs/heads/odd")).toBeUndefined();
    writeFileSync(join(dir, ".git", "packed-refs"), "another format\n");
    expect(readRef(dir, "refs/heads/none")).toBeUndefined();
    for (const name of [
      "refs/heads/../../HEAD",
      "refs/heads/a.lock",
      "refs/heads/main~1",
      "refs/heads/",
      "FETCH_HEAD",
      "main",
    ])
      expect([name, readRef(dir, name)]).toEqual([name, undefined]);
  });

  it("a name that is not plain: every plain one is a name git accepts", () => {
    const names = ["main", "ofs/t-1", "v1.2_x", "a@b", "@", "-dash", "+x=#1"];
    const parts = ["", ".", "a..b", "a.lock", "a.lock/b", ".a", "a/.b", "a."];
    const slashes = ["a/", "/a", "a//b"];
    const signs = [
      " ",
      ":refs/heads/",
      "~",
      "^",
      "?",
      "*",
      "[",
      "\\",
      "@{",
      "\n",
    ];
    const others = [...parts, ...slashes, ...signs.map((s) => `a${s}b`), "a\n"];
    for (const name of [...names, ...others]) {
      const ref = `refs/heads/${name}`;
      const accepted =
        asked(temp("any"), "check-ref-format", ref) !== undefined;
      expect([name, accepted]).toEqual([name, names.includes(name)]);
      expect([name, isPlainRef(ref)]).toEqual([name, accepted]);
    }
  });

  it("a search for the repository, or a git directory, set by the environment", async () => {
    const dir = branched();
    const other = repository();
    vi.stubEnv("GIT_DIR", join(other, ".git"));
    expect(await headCommit(dir)).toBe(asked(dir, "rev-parse", "HEAD"));
    vi.stubEnv("GIT_DIR", undefined);
    vi.stubEnv("GIT_CEILING_DIRECTORIES", temp("ceiling"));
    await expectAsked(dir);
  });
});

describe("the working tree's record, read at once", () => {
  it("names the commit, the branch, the upstream and the changes", async () => {
    const dir = branched();
    const commit = gitIn(dir, "rev-parse", "main");
    const clean = { source: "worktree", commit, checkedOut: "main" };
    expect(await worktreeRecord(dir)).toEqual({ ...clean, dirty: false });
    gitIn(dir, "update-ref", "refs/remotes/origin/main", "ofs/side");
    gitIn(dir, "branch", "-q", "--set-upstream-to=origin/main");
    const upstream = asked(dir, "rev-parse", "--abbrev-ref", "@{upstream}");
    const behind = Number(asked(dir, "rev-list", "--count", "HEAD..@{u}"));
    expect([upstream, behind]).toEqual(["origin/main", 1]);
    writeFileSync(join(dir, "new.txt"), "untracked\n");
    expect(await worktreeRecord(dir)).toEqual({
      ...clean,
      upstream,
      behind,
      dirty: true,
    });
    // An upstream whose branch is gone is not recorded.
    gitIn(dir, "update-ref", "-d", "refs/remotes/origin/main");
    expect(await worktreeRecord(dir)).toEqual({ ...clean, dirty: true });
  });

  it("names a branch as git shortens it when a tag has its name", async () => {
    const dir = branched();
    gitIn(dir, "tag", "main");
    const name = asked(dir, "symbolic-ref", "--short", "HEAD");
    expect(name).toBe("heads/main");
    expect((await worktreeRecord(dir)).checkedOut).toBe(name);
  });

  it("names no branch in detached HEAD and no commit before the first", async () => {
    const dir = branched();
    const commit = gitIn(dir, "rev-parse", "HEAD");
    gitIn(dir, "checkout", "-q", "--detach");
    expect(await worktreeRecord(dir)).toEqual({
      source: "worktree",
      commit,
      dirty: false,
    });
    const fresh = temp("fresh");
    gitIn(fresh, "init", "-q", "-b", "main");
    expect(await worktreeRecord(fresh)).toEqual({
      source: "worktree",
      checkedOut: "main",
      dirty: false,
    });
  });

  it("records what git can still say when the status cannot be read", async () => {
    const dir = branched();
    const commit = gitIn(dir, "rev-parse", "HEAD");
    writeFileSync(join(dir, ".git", "index"), "not an index");
    expect(asked(dir, "status")).toBeUndefined();
    expect(await worktreeRecord(dir)).toEqual({
      source: "worktree",
      commit,
      checkedOut: "main",
    });
  });
});
