/**
 * Small git helpers. git runs with argument arrays (no shell), without the caller's
 * `GIT_DIR`-style variables, and with `core.hooksPath` pointed at nothing for commands that
 * would run the user's hooks.
 */
import { execFile, execFileSync, spawn } from "node:child_process";
import { realpathSync, statSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { factorySnapshotPath, snapshotFactoryRoot } from "../exec/home.js";
import type { RegisteredFactory } from "./config.js";
import { readRef, repositoryAt } from "./git-files.js";
import { parseRemoteUrl, type RemoteRepo } from "./remote.js";

export interface GitResult {
  code: number;
  stdout: string;
  stderr: string;
}

const SCRUB = [
  "GIT_DIR",
  "GIT_WORK_TREE",
  "GIT_INDEX_FILE",
  "GIT_COMMON_DIR",
  "GIT_OBJECT_DIRECTORY",
  "GIT_PREFIX",
];

/** Never run the user's hooks when adding a worktree, moving one to a branch or committing. */
export const NO_HOOKS = ["-c", "core.hooksPath=/dev/null"];

/** git's messages untranslated, whatever the user's language: for a caller that reads them. */
export const UNTRANSLATED = { LANGUAGE: "C" };

function gitEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  for (const name of SCRUB) delete env[name];
  env["GIT_TERMINAL_PROMPT"] = "0";
  return env;
}

/**
 * Runs `git -C <cwd> <args>`. Never throws for a non-zero exit; throws when git cannot be started.
 * `extraEnv` is set after the caller's git variables are removed (a temporary `GIT_INDEX_FILE`).
 */
export function git(
  cwd: string,
  args: readonly string[],
  timeoutMs = 60_000,
  extraEnv: Readonly<Record<string, string>> = {},
): Promise<GitResult> {
  return new Promise((done, fail) => {
    execFile(
      "git",
      ["-C", cwd, ...args],
      {
        env: { ...gitEnv(), ...extraEnv },
        timeout: timeoutMs,
        maxBuffer: 16 * 1024 * 1024,
      },
      (error, stdout, stderr) => {
        if (!error) {
          done({ code: 0, stdout, stderr });
          return;
        }
        const code = error.code;
        if (typeof code === "number") done({ code, stdout, stderr });
        else if (code === "ENOENT")
          fail(new Error("git is not installed or not on PATH"));
        else if (error.killed)
          done({ code: 124, stdout, stderr: `${stderr}git timed out` });
        else fail(error);
      },
    );
  });
}

/**
 * Runs `git -C <cwd> <args>` with `input` on its standard input and hands its output to `onData`
 * chunk by chunk, as bytes (`git cat-file --batch` writes file contents, which are not always
 * text, and may be larger than is wise to hold). `onData` returning false stops git. Resolves to
 * git's exit code; never throws for a non-zero exit; throws when git cannot be started.
 */
export function gitStream(
  cwd: string,
  args: readonly string[],
  io: { input: string; onData: (chunk: Buffer) => boolean },
  extraEnv: Readonly<Record<string, string>> = {},
): Promise<number> {
  return new Promise((done, fail) => {
    const child = spawn("git", ["-C", cwd, ...args], {
      env: { ...gitEnv(), ...extraEnv },
      stdio: ["pipe", "pipe", "ignore"],
    });
    child.stdout.on("data", (chunk: Buffer) => {
      if (!io.onData(chunk)) child.kill();
    });
    // A reader that stopped early closes the pipe git writes its input on.
    child.stdin.on("error", () => undefined);
    child.on("error", (error: NodeJS.ErrnoException) =>
      fail(
        error.code === "ENOENT"
          ? new Error("git is not installed or not on PATH")
          : error,
      ),
    );
    child.on("close", (code) => done(code ?? 1));
    child.stdin.end(io.input);
  });
}

/** Runs git synchronously; the trimmed output, or undefined on any failure. For quick reads only. */
export function gitSync(
  cwd: string,
  args: readonly string[],
): string | undefined {
  try {
    const out = execFileSync("git", ["-C", cwd, ...args], {
      env: gitEnv(),
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15_000,
    }).trim();
    return out === "" ? undefined : out;
  } catch {
    return undefined;
  }
}

/**
 * The commit `name` names now (`HEAD`, `MERGE_HEAD` or a full ref name), or undefined when it
 * names none: from git's files, else from git (`git-files.ts`).
 */
export async function refId(
  cwd: string,
  name: string,
): Promise<string | undefined> {
  const known = readRef(cwd, name);
  if (known !== undefined) return known.id;
  const asked = await git(cwd, ["rev-parse", "--verify", "--quiet", name]);
  return asked.code === 0 ? asked.stdout.trim() : undefined;
}

/** Like `git`, but throws with git's own message on a non-zero exit. */
export async function gitOk(
  cwd: string,
  args: readonly string[],
): Promise<string> {
  const result = await git(cwd, args);
  if (result.code !== 0) {
    const message =
      result.stderr.trim().split("\n").slice(-3).join(" ") ||
      `exit ${result.code}`;
    throw new Error(`git ${args[0] ?? ""} failed: ${message}`);
  }
  return result.stdout;
}

/**
 * The absolute, symlink-free path of `path`, in the form git prints. The native call matters on
 * Windows: the JavaScript `realpathSync` keeps an 8.3 short name (`RUNNER~1`) that git expands,
 * so the two would name one folder differently.
 */
export function realPath(path: string): string {
  try {
    return realpathSync.native(resolve(path));
  } catch {
    return resolve(path);
  }
}

/**
 * `path` when it is a folder, else the nearest folder above it; undefined when none is (a file
 * on the way is not a folder git can run in).
 */
export function nearestFolder(path: string): string | undefined {
  let at = path;
  for (;;) {
    try {
      if (statSync(at).isDirectory()) return at;
    } catch {
      // Not there: look above.
    }
    const up = dirname(at);
    if (up === at) return undefined;
    at = up;
  }
}

/**
 * Like `nearestFolder`, but only a folder that is its own real path: a folder reached through a
 * symbolic link (one a checkout put where a registered folder was) is passed over, so git runs
 * where `path` really is and not where a link points. `path` is a real path, as the registry
 * records it.
 */
export function unlinkedFolder(path: string): string | undefined {
  let at = nearestFolder(path);
  while (at !== undefined && realPath(at) !== at) {
    const up = dirname(at);
    at = up === at ? undefined : nearestFolder(up);
  }
  return at;
}

/**
 * The folder a viewer reads a registered factory's files from, synchronously and without
 * writing (the control room's overview; 417): the registered folder for the working tree,
 * else the copy of the commit the source branch names as last fetched. Nothing is fetched and
 * nothing is copied: undefined when the branch names no commit or no task or `ofs register`
 * wrote the copy of its commit yet. It is here, with the git reads it makes, because every
 * read command loads this module already (373).
 */
export function viewedSourceFolder(
  entry: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const branch = entry.source?.branch;
  if (branch === undefined) return entry.path;
  // Run from the nearest folder there is: the checkout may not hold the factory's folder.
  // A link the checkout put on the way is not followed, as the runtime does not follow it.
  const cwd = unlinkedFolder(entry.path);
  if (cwd === undefined) return undefined;
  // A local branch of that name first, as git and the runtime resolve it, and an alias of a
  // branch (a symbolic ref) is no source at all, as the runtime refuses it (417).
  const commitOf = (ref: string) => {
    const known = readRef(cwd, ref);
    const alias =
      known === undefined
        ? gitSync(cwd, ["symbolic-ref", "--quiet", ref])
        : known.target;
    if (alias !== undefined) return null;
    if (known !== undefined && known.id === undefined) return undefined;
    return gitSync(cwd, [
      "rev-parse",
      "--verify",
      "--quiet",
      `${ref}^{commit}`,
    ]);
  };
  const local = commitOf(`refs/heads/${branch}`);
  const commit =
    local === undefined ? commitOf(`refs/remotes/${branch}`) : local;
  if (commit === undefined || commit === null) return undefined;
  return snapshotFactoryRoot(factorySnapshotPath(entry.path, commit, env));
}

/** The (real) top-level directory of the work tree that holds `dir`, or undefined when `dir` is not in one. */
export async function workTreeRoot(dir: string): Promise<string | undefined> {
  const known = repositoryAt(dir);
  if (known !== undefined) return known === "none" ? undefined : known.top;
  let result: GitResult;
  try {
    result = await git(dir, ["rev-parse", "--show-toplevel"]);
  } catch {
    return undefined;
  }
  const top = result.stdout.trim();
  return result.code === 0 && top !== "" ? realPath(top) : undefined;
}

/** The common git directory of a folder, or undefined when it is no git work tree. */
export function commonDirOf(dir: string): string | undefined {
  const known = repositoryAt(dir);
  if (known !== undefined)
    return known === "none" ? undefined : realPath(known.commonDir);
  const common = gitSync(dir, [
    "rev-parse",
    "--path-format=absolute",
    "--git-common-dir",
  ]);
  return common === undefined ? undefined : realPath(common);
}

/**
 * Every remote of the repository at `dir` that parses as a forge repository, from one
 * `git remote -v`: the fetch address of each remote, as `git remote get-url <name>` prints it
 * (the first address, with `url.<base>.insteadOf` applied). A remote with no address is skipped.
 */
export async function remotes(
  dir: string,
): Promise<Array<{ remote: string; repo: RemoteRepo }>> {
  const list = await git(dir, ["remote", "-v"]);
  if (list.code !== 0) return [];
  const out: Array<{ remote: string; repo: RemoteRepo }> = [];
  for (const line of list.stdout.split("\n")) {
    const found = /^(\S+)\t(.*) \(fetch\)$/.exec(
      line.trim() === "" ? "" : line,
    );
    if (found === null) continue;
    const repo = parseRemoteUrl((found[2] ?? "").trim());
    if (repo) out.push({ remote: found[1] ?? "", repo });
  }
  return out;
}

/**
 * Whether git has a name and an email to commit with in `path`, in one call: `git config
 * user.name` and `user.email` each print the last value of their key, and so does the last line
 * of `--get-regexp` for it.
 */
export async function hasIdentity(path: string): Promise<boolean> {
  const out = (
    await git(path, ["config", "--get-regexp", "^user\\.(name|email)$"])
  ).stdout;
  const last = new Map<string, string>();
  for (const line of out.split("\n")) {
    const space = line.indexOf(" ");
    if (space > 0) last.set(line.slice(0, space), line.slice(space + 1).trim());
  }
  return (
    (last.get("user.name") ?? "") !== "" &&
    (last.get("user.email") ?? "") !== ""
  );
}
