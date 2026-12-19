/**
 * Small git helpers. git runs with argument arrays (no shell), without the caller's
 * `GIT_DIR`-style variables, and with `core.hooksPath` pointed at nothing for commands that
 * would run the user's hooks.
 */
import { execFile, execFileSync } from "node:child_process";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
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

/** The (real) top-level directory of the work tree that holds `dir`, or undefined when `dir` is not in one. */
export async function workTreeRoot(dir: string): Promise<string | undefined> {
  let result: GitResult;
  try {
    result = await git(dir, ["rev-parse", "--show-toplevel"]);
  } catch {
    return undefined;
  }
  const top = result.stdout.trim();
  return result.code === 0 && top !== "" ? realPath(top) : undefined;
}

/** Every remote of the repository at `dir` that parses as a forge repository. */
export async function remotes(
  dir: string,
): Promise<Array<{ remote: string; repo: RemoteRepo }>> {
  const list = await git(dir, ["remote"]);
  if (list.code !== 0) return [];
  const out: Array<{ remote: string; repo: RemoteRepo }> = [];
  for (const remote of list.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const url = await git(dir, ["remote", "get-url", remote]);
    const repo = url.code === 0 ? parseRemoteUrl(url.stdout.trim()) : undefined;
    if (repo) out.push({ remote, repo });
  }
  return out;
}
