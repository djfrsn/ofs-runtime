import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

/** The git commands of a benchmark trial. */

const run = promisify(execFile);

/**
 * Before every command: nothing a repository's own configuration names is started. The agent can
 * write the configuration of its copy, and these commands run outside its permission policy.
 */
const OWN_RULES = [
  "-c",
  "core.hooksPath=/dev/null",
  "-c",
  "core.fsmonitor=false",
  "-c",
  "gc.auto=0",
  "-c",
  "maintenance.auto=false",
];

interface GitOptions {
  /** On top of this process's environment. */
  env?: NodeJS.ProcessEnv;
  /** Written to the command's standard input. */
  input?: string;
}

/** Runs git in `cwd` and gives its standard output; throws when it fails. */
export async function git(
  cwd: string,
  args: readonly string[],
  options: GitOptions = {},
): Promise<string> {
  const started = run("git", [...OWN_RULES, ...args], {
    cwd,
    maxBuffer: 256 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0", ...options.env },
  });
  // A command that ends without reading its input closes the pipe; its exit code says the rest.
  started.child.stdin?.on("error", () => {});
  started.child.stdin?.end(options.input ?? "");
  return (await started).stdout;
}

/**
 * Runs git in `cwd` and gives its output line by line, however much it is: `git` holds all of it at
 * once. Exit code 1 without a message is git's own answer for "nothing found".
 */
export async function gitLines(
  cwd: string,
  args: readonly string[],
  onLine: (line: string) => void,
): Promise<void> {
  const child = spawn("git", [...OWN_RULES, ...args], {
    cwd,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
  let said = "";
  child.stderr.setEncoding("utf8").on("data", (text: string) => {
    said += text;
  });
  const lines = createInterface({ input: child.stdout }).on("line", onLine);
  const [[code]] = await Promise.all([
    once(child, "close"),
    once(lines, "close"),
  ]);
  if (code !== 0 && (code !== 1 || said !== ""))
    throw new Error(`git ${args[0] ?? ""} failed: ${said.trim()}`);
}

export async function gitOk(
  cwd: string,
  args: readonly string[],
): Promise<boolean> {
  try {
    await git(cwd, args);
    return true;
  } catch {
    return false;
  }
}
