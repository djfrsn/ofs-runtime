/**
 * Finding `git` and `gh` on this machine and running them.
 *
 * A delivery never goes through a shell: the program is looked up on `PATH` (with `PATHEXT` on
 * Windows, as `src/exec/shells.ts` looks up a shell) and started with an argument list, so a
 * title or a branch name is an argument and never part of a command line. Both run with the
 * cleaned environment of a command the runtime runs (docs/config.md), so a credential of this
 * machine reaches them only through `commands.env.pass`, and the runtime never reads one.
 */
import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { delimiter, isAbsolute, join, win32 } from "node:path";

/** What the runtime sets for `git` and `gh` on top of the cleaned environment. */
export const TOOL_ENV: NodeJS.ProcessEnv = {
  /** Never stop for a password prompt: a delivery runs with nobody at the terminal. */
  GIT_TERMINAL_PROMPT: "0",
  GH_PROMPT_DISABLED: "1",
  GH_NO_UPDATE_NOTIFIER: "1",
  NO_COLOR: "1",
};

/** What one run of `git` or `gh` ended as. Never throws for a non-zero exit. */
export interface ProgramResult {
  /** Exit code, or null when the program could not be started or was killed. */
  code: number | null;
  stdout: string;
  stderr: string;
}

export interface ProgramOptions {
  cwd: string;
  env: NodeJS.ProcessEnv;
  timeoutMs: number;
  /** Written to the program's standard input, which is then closed. */
  input?: string | undefined;
  /** Aborting it kills the program, which then ends with code `null`. */
  signal?: AbortSignal | undefined;
}

/** How long one `git` or `gh` command may take before it is killed. */
export const PROGRAM_TIMEOUT_MS = 120_000;

/** The value of a variable whatever the case of its name, as Windows reads it. */
function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const lower = name.toLowerCase();
  const key = Object.keys(env).find((k) => k.toLowerCase() === lower);
  return key === undefined ? undefined : env[key];
}

/** Whether `path` is a file this process may execute. */
function executable(path: string): boolean {
  try {
    if (!statSync(path).isFile()) return false;
    accessSync(path, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * The absolute path of a program on this machine, or undefined when it has none: the name looked
 * for in the absolute entries of the given `PATH`, with `PATHEXT` on Windows. The environment is
 * the one the program will be started with, so what `ofs doctor` reports and what a delivery
 * finds are the same list.
 */
export function programPath(
  name: string,
  env: NodeJS.ProcessEnv,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const windows = platform === "win32";
  const extensions = windows
    ? (envValue(env, "PATHEXT") ?? "").split(";").filter((e) => e !== "")
    : [];
  const pathJoin = windows ? win32.join : join;
  const dirs = (envValue(env, "PATH") ?? "")
    .split(windows ? ";" : delimiter)
    .filter((dir) => dir !== "" && isAbsolute(dir));
  for (const dir of dirs)
    for (const suffix of ["", ...extensions]) {
      const candidate = pathJoin(dir, name + suffix);
      if (executable(candidate)) return candidate;
    }
  return undefined;
}

/**
 * Runs a program with an argument list and the given environment, keeping its two output streams
 * apart (a `--json` answer is read from standard output alone). A program that cannot be started
 * ends with code `null` and its message in `stderr`.
 */
export function runProgram(
  file: string,
  args: readonly string[],
  options: ProgramOptions,
): Promise<ProgramResult> {
  return new Promise((done) => {
    const child = execFile(
      file,
      [...args],
      {
        cwd: options.cwd,
        env: options.env,
        timeout: options.timeoutMs,
        maxBuffer: 8 * 1024 * 1024,
        windowsHide: true,
        signal: options.signal,
      },
      (error, stdout, stderr) => {
        if (!error) {
          done({ code: 0, stdout, stderr });
          return;
        }
        const code = error.code;
        done({
          code: Number.isInteger(code) ? Number(code) : null,
          stdout,
          stderr: Number.isInteger(code) ? stderr : `${stderr}${error.message}`,
        });
      },
    );
    if (options.input === undefined) return;
    // A program that ended early closes the pipe; how it ended is what the caller is told.
    child.stdin?.on("error", () => undefined);
    child.stdin?.end(options.input);
  });
}

/** What a removed credential is written as, so a reader sees that something was taken out. */
const REMOVED = "***";

/**
 * Text with the user information of every URL removed (`https://user:token@host/…` becomes
 * `https://host/…`). Every message built from the output of `git` or `gh` goes through it, so a
 * remote URL that carries a credential never reaches the log (docs/delivery.md).
 *
 * `secrets` are removed outright wherever they appear: a `gh` run made with the token of a named
 * identity passes that token and the JSON Web Token it was asked for, so neither can reach an
 * event, a log line or a message of a failed attempt (docs/delivery.md).
 */
export function withoutCredentials(
  text: string,
  secrets: readonly string[] = [],
): string {
  let out = text.replace(/([a-z][a-z0-9+.-]*:\/\/)[^\s/@]*@/gi, "$1");
  for (const secret of secrets) {
    if (secret === "") continue;
    out = out.split(secret).join(REMOVED);
  }
  return out;
}

/** The last `lines` non-empty lines of a program's output, without any credential. */
export function tail(text: string, lines = 3): string {
  return withoutCredentials(text)
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l !== "")
    .slice(-lines)
    .join("; ");
}
