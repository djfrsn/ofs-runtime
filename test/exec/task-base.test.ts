/**
 * `OFS_TASK_BASE` (docs/execution.md): which base a command of a factory is given, and that the
 * runtime's own value is the last word on that name — a machine that passes it through
 * `commands.env.pass` cannot give a command a base of its own.
 */
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buildCommandEnv } from "../../src/exec/command-env.js";
import {
  TASK_BASE_ENV,
  taskBaseCommit,
  withTaskBase,
} from "../../src/exec/task-base.js";
import type { PreparedWorkspace } from "../../src/exec/workspace.js";

const BASE = "9f1c0b6d3a5e47c18f2b90d4e6a7c3b812f5d904";
const OTHER = "1a2b3c4d5e6f78901a2b3c4d5e6f78901a2b3c4d";
const ROOT = join("/tmp", "ofs-task-base", "t-k3m9qa");

/** One git worktree: the workspace is that worktree, and its base is the one the log holds. */
const ONE_WORKTREE: PreparedWorkspace = {
  cwd: join(ROOT, "ofs-runtime"),
  git: true,
  baseCommit: BASE,
  repos: [
    {
      repository: "github:gigabrain-os/ofs-runtime",
      dir: "ofs-runtime",
      branch: "ofs/t-k3m9qa",
      baseCommit: BASE,
    },
  ],
  branch: "ofs/t-k3m9qa",
};

/** Two worktrees, each a folder of the workspace; the workspace itself is no work tree. */
const TWO_WORKTREES: PreparedWorkspace = {
  cwd: ROOT,
  git: false,
  baseCommit: null,
  repos: [
    { repository: "api", dir: "api", branch: "b", baseCommit: BASE },
    { repository: "web", dir: "web", branch: "b", baseCommit: OTHER },
  ],
};

/** The cleaned environment of a machine that passes `OFS_TASK_BASE` through, under `name`. */
const passed = (name: string = TASK_BASE_ENV): NodeJS.ProcessEnv =>
  buildCommandEnv({
    parent: { PATH: "/usr/bin", [name]: "a-commit-of-its-own" },
    pass: [name],
    platform: "linux",
  });

describe("the base a command is given", () => {
  it("is the base of the one worktree, for the workspace and for a folder inside it", () => {
    expect(taskBaseCommit(ONE_WORKTREE, ONE_WORKTREE.cwd)).toBe(BASE);
    expect(
      taskBaseCommit(ONE_WORKTREE, join(ONE_WORKTREE.cwd, "src", "exec")),
    ).toBe(BASE);
  });

  it("is absent for a folder outside the task's worktree", () => {
    expect(
      taskBaseCommit(ONE_WORKTREE, join(ROOT, "elsewhere")),
    ).toBeUndefined();
  });

  it("is the base of the repository the command runs in when the task has several", () => {
    expect(taskBaseCommit(TWO_WORKTREES, join(ROOT, "api"))).toBe(BASE);
    expect(taskBaseCommit(TWO_WORKTREES, join(ROOT, "web", "src"))).toBe(OTHER);
    // The workspace folder itself is in no repository, and neither is a folder beside them.
    expect(taskBaseCommit(TWO_WORKTREES, ROOT)).toBeUndefined();
    expect(taskBaseCommit(TWO_WORKTREES, join(ROOT, "notes"))).toBeUndefined();
  });

  it("is absent for a plain folder, which has no base in the log", () => {
    const plain: PreparedWorkspace = {
      cwd: ROOT,
      git: false,
      baseCommit: null,
    };
    expect(taskBaseCommit(plain, ROOT)).toBeUndefined();
  });
});

describe("the name on a command's environment", () => {
  it("is the runtime's base, over anything the machine passes through", () => {
    expect(passed()[TASK_BASE_ENV]).toBe("a-commit-of-its-own");
    expect(withTaskBase(passed(), BASE)[TASK_BASE_ENV]).toBe(BASE);
  });

  it("is taken away when the task's log holds no base", () => {
    const env = withTaskBase(passed(), undefined);
    expect(TASK_BASE_ENV in env).toBe(false);
    // Nothing else of the cleaned environment is touched.
    expect(env["PATH"]).toBe("/usr/bin");
  });

  // Windows resolves a variable without regard to case, so a name that differs only in case
  // would be a second answer to `%OFS_TASK_BASE%` there. Every spelling goes.
  it("is the only spelling of that name left, whatever case the machine passed", () => {
    const other = TASK_BASE_ENV.toLowerCase();
    expect(passed(other)[other]).toBe("a-commit-of-its-own");
    const set = withTaskBase(passed(other), BASE);
    expect(Object.keys(set).toSorted()).toEqual([
      "OFS_HOME",
      TASK_BASE_ENV,
      "PATH",
    ]);
    expect(set[TASK_BASE_ENV]).toBe(BASE);
    const none = withTaskBase(passed(other), undefined);
    expect(Object.keys(none).toSorted()).toEqual(["OFS_HOME", "PATH"]);
  });
});
