/** Measures the application at another commit, in a temporary worktree (docs/guarantees.md). */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { InvalidError, readGuarantees } from "./format.mjs";
import { numberOf } from "./judge.mjs";
import { failureOf, runCommand } from "./run-command.mjs";

const INSTALL_SECONDS = 600;
/** The worktree's folder is named after the checker's process, so that a later one can tell. */
const PREFIX = "guarantees-base-";
/** The whole name `mkdtemp` gives it, so that a person's own worktree is not taken for one. */
const LEFT_OVER = /^guarantees-base-(\d+)-[A-Za-z0-9]{6}$/;
/** A hook of git sets these for what it starts, and they win over the folder git is run in. */
const HOOK_ENV = new Set([
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_PREFIX",
]);

/**
 * Runs git to its end without giving way to anything else, a signal included: a stop is then
 * handled before or after it, and never between a worktree and the note that there is one.
 */
function git(cwd, args) {
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !HOOK_ENV.has(name)),
  );
  const { status, stdout, stderr, error } = spawnSync("git", args, {
    cwd,
    env: { ...env, GIT_TERMINAL_PROMPT: "0" },
    encoding: "utf8",
    windowsHide: true,
  });
  const said = error?.message ?? stderr.trim().split("\n").at(-1);
  return { ok: status === 0, out: (stdout ?? "").replace(/\r?\n$/, ""), said };
}

function removeWorktree(repository, tree) {
  const remove = () =>
    git(repository, ["worktree", "remove", "--force", "--force", tree]);
  try {
    if (remove().ok) return;
    // What git could not delete is deleted here; then git forgets the worktree.
    rmSync(tree, { recursive: true, force: true, maxRetries: 5 });
    remove();
  } catch (error) {
    process.stderr.write(
      `the temporary worktree ${tree} could not be removed: ${error.message}\n`,
    );
  }
}

function isRunning(pid) {
  try {
    return process.kill(pid, 0);
  } catch (error) {
    return error.code === "EPERM";
  }
}

/** Removes the worktrees of checkers that were killed outright and could not do it themselves. */
function removeLeftOvers(repository) {
  const { out } = git(repository, ["worktree", "list", "--porcelain"]);
  for (const line of out.split(/\r?\n/)) {
    if (!line.startsWith("worktree ")) continue;
    const tree = line.slice("worktree ".length);
    const pid = Number(LEFT_OVER.exec(basename(tree))?.[1]);
    if (pid > 0 && existsSync(tree) && !isRunning(pid))
      removeWorktree(repository, tree);
  }
}

/** Checks the commit out: `{ tree }`, or `{ reason }` when that could not be done. */
function checkOut(repository, commit) {
  removeLeftOvers(repository);
  const tree = mkdtempSync(join(tmpdir(), `${PREFIX}${process.pid}-`));
  // However the checker ends, a signal and a fault of its own included.
  process.on("exit", () => removeWorktree(repository, tree));
  // The repository's hooks are for a person's checkout, and this is not one.
  const noHooks = `core.hooksPath=${join(tree, "no-hooks")}`;
  const add = ["worktree", "add", "--detach", "--quiet", tree, commit];
  const { ok, said } = git(repository, ["-c", noHooks, ...add]);
  return ok
    ? { tree }
    : { reason: `The base could not be checked out: ${said}.` };
}

/** The guarantees of the base's own file, or why there are none. */
function guaranteesAt(file) {
  const name = basename(file);
  if (!existsSync(file))
    return {
      absent: true,
      reason: `It did not exist at the base, which has no ${name}.`,
    };
  try {
    return { guarantees: readGuarantees(file).guarantees };
  } catch (error) {
    const problem = String(error.problems?.[0] ?? error.message);
    return {
      reason: `The ${name} of the base is not valid: ${problem.replace(`${file}: `, "")}.`,
    };
  }
}

/** Why the application's install step failed at the base; undefined when it did not. */
async function runInstall(install, cwd) {
  if (install === undefined) return undefined;
  const seconds = install.timeoutSeconds ?? INSTALL_SECONDS;
  const failure = failureOf(await runCommand(install, cwd, seconds), seconds);
  return failure && `The install step at the base ${failure}.`;
}

/** The full id of the commit `name`, and where in its repository the folder of `file` is. */
function locate(name, file) {
  const folder = dirname(file);
  const prefix = git(folder, ["rev-parse", "--show-prefix"]);
  if (!prefix.ok)
    throw new InvalidError([
      `--base needs ${file} to be in a git repository: ${prefix.said}`,
    ]);
  const verify = ["rev-parse", "--verify", "--quiet", "--end-of-options"];
  const { ok, out } = git(folder, [...verify, `${name}^{commit}`]);
  if (!ok)
    throw new InvalidError([
      `--base ${JSON.stringify(name)} is not a commit of the repository of ${file}`,
    ]);
  return { commit: out, prefix: prefix.out };
}

/**
 * The application of `file` at the commit `name`; an `InvalidError` when there is no such commit.
 * `before(guarantee)` measures by the base's own file and gives `{ value, unit }`, or
 * `{ reason }` when there is no number, with `absent` when the guarantee did not exist there.
 * Nothing is checked out before the first is asked for, and the worktree is removed when the
 * checker ends.
 */
export function openBase(name, file, install) {
  const { commit, prefix } = locate(name, file);
  const open = () => {
    const { tree, reason } = checkOut(dirname(file), commit);
    if (reason !== undefined) return { reason };
    const cwd = join(tree, prefix);
    return { cwd, ...guaranteesAt(join(cwd, basename(file))) };
  };
  let there;
  let installed;
  return {
    commit,
    async before({ id }) {
      there ??= open();
      const { cwd, guarantees, ...none } = there;
      if (guarantees === undefined) return none;
      const guarantee = guarantees.find((other) => other.id === id);
      if (guarantee === undefined)
        return {
          absent: true,
          reason: `It did not exist at the base, whose ${basename(file)} has no "${id}".`,
        };
      installed ??= runInstall(install, cwd);
      const reason = await installed;
      return reason === undefined ? numberOf(guarantee, cwd) : { reason };
    },
  };
}
