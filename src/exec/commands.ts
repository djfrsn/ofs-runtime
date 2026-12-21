import { execFile, spawn, type ChildProcessByStdio } from "node:child_process";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { Readable } from "node:stream";
import type { ShellArgv } from "./shells.js";

export interface CommandResult {
  /** Exit code, or null when the process was killed (timeout, signal, failure to start). */
  exitCode: number | null;
  timedOut: boolean;
  /** Combined stdout and stderr, truncated to the last `maxOutput` characters. */
  output: string;
  /** Standard output alone, when `stdoutLimit` asked for it: its head, and whether it was longer. */
  stdout?: { text: string; overflow: boolean };
}

export interface CommandOptions {
  cwd: string;
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
  /** Keep at most this many characters of output (the tail). Default 16000. */
  maxOutput?: number;
  /** Aborted: the command and what it started are killed, as at the timeout. The caller reads the signal. */
  signal?: AbortSignal;
  /** Keep standard output apart too, up to this many characters (a poll trigger reads its items from it). */
  stdoutLimit?: number;
}

/** A started command: its two output streams are piped, its input is closed. */
type Started = ChildProcessByStdio<null, Readable, Readable>;

/** True on a machine that puts a command in its own process group, so a timeout kills the tree. */
const POSIX = process.platform !== "win32";

/**
 * Runs a shell command asynchronously (never blocks the event loop, so leases keep their
 * heartbeat and other tasks keep running). Only the exit code decides success.
 *
 * The shell is this machine's (`/bin/sh` or `cmd.exe`): a check and a gate's `openIf` cannot
 * choose one. A command stage does (`runShellCommand`).
 */
export function runCommand(
  command: string,
  options: CommandOptions,
): Promise<CommandResult> {
  return watch(
    () =>
      spawn(command, {
        cwd: options.cwd,
        env: options.env ?? process.env,
        shell: true,
        detached: POSIX,
        stdio: ["ignore", "pipe", "pipe"],
      }),
    options,
  );
}

/**
 * Runs a command stage's command: the shell the factory named is the program and the command is
 * one argument to it (`sh -c <command>`), never `spawn(..., { shell: true })`. Otherwise it is
 * run and stopped exactly as a check is.
 */
export function runShellCommand(
  argv: ShellArgv,
  options: CommandOptions,
): Promise<CommandResult> {
  return watch(
    () =>
      spawn(argv.file, argv.args, {
        cwd: options.cwd,
        env: options.env ?? process.env,
        windowsVerbatimArguments: argv.verbatim === true,
        detached: POSIX,
        stdio: ["ignore", "pipe", "pipe"],
      }),
    options,
  );
}

/** Collects the output of a started command and kills it at the timeout. */
function watch(
  start: () => Started,
  options: CommandOptions,
): Promise<CommandResult> {
  const maxOutput = options.maxOutput ?? 16_000;
  return new Promise((resolve) => {
    let output = "";
    let stdout = "";
    let overflow = false;
    let timedOut = false;
    let settled = false;
    const append = (chunk: Buffer): void => {
      output += chunk.toString("utf8");
      if (output.length > maxOutput * 2) output = output.slice(-maxOutput);
    };
    const limit = options.stdoutLimit;
    // A character split across two chunks is decoded whole.
    const decoder = new StringDecoder("utf8");
    const keep = (chunk: Buffer): void => {
      if (limit === undefined || overflow) return;
      stdout += decoder.write(chunk);
      if (stdout.length <= limit) return;
      overflow = true;
      stdout = stdout.slice(0, limit);
    };
    const child = start();
    const finish = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      const result: CommandResult = {
        exitCode,
        timedOut,
        output: output.slice(-maxOutput),
      };
      if (limit !== undefined)
        result.stdout = {
          text: overflow ? stdout : stdout + decoder.end(),
          overflow,
        };
      resolve(result);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop(child);
    }, options.timeoutMs);
    const onAbort = (): void => stop(child);
    if (options.signal?.aborted) onAbort();
    else options.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout.on("data", append);
    child.stdout.on("data", keep);
    child.stderr.on("data", append);
    child.on("error", (error) => {
      output += `\n${error.message}`;
      finish(null);
    });
    child.on("close", (code) => finish(timedOut ? null : code));
  });
}

/** Kills the started process alone; it may be gone already. */
function killOne(child: Started): void {
  try {
    child.kill("SIGKILL");
  } catch {
    // already gone
  }
}

/**
 * Stops a command and what it started. On POSIX the command has a process group of its own,
 * and the group is killed. Windows has no process groups: `taskkill /t /f` ends the shell and
 * every process whose parent chain leads to it, and the shell alone is killed when `taskkill`
 * cannot run. A descendant whose parent already exited is not in that chain and keeps running
 * (docs/execution.md).
 */
function stop(child: Started): void {
  const pid = child.pid;
  if (pid === undefined) {
    killOne(child);
    return;
  }
  if (POSIX) {
    try {
      process.kill(-pid, "SIGKILL");
    } catch {
      killOne(child);
    }
    return;
  }
  const root = process.env["SystemRoot"] ?? "C:\\Windows";
  execFile(
    join(root, "System32", "taskkill.exe"),
    ["/pid", String(pid), "/t", "/f"],
    { windowsHide: true },
    (error) => {
      if (error) killOne(child);
    },
  );
}
