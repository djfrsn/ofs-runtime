import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import type { ShellArgv } from "./shells.js";

export interface CommandResult {
  /** Exit code, or null when the process was killed (timeout, signal, failure to start). */
  exitCode: number | null;
  timedOut: boolean;
  /** Combined stdout and stderr, truncated to the last `maxOutput` characters. */
  output: string;
}

export interface CommandOptions {
  cwd: string;
  timeoutMs: number;
  env?: NodeJS.ProcessEnv;
  /** Keep at most this many characters of output (the tail). Default 16000. */
  maxOutput?: number;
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
    let timedOut = false;
    let settled = false;
    const append = (chunk: Buffer): void => {
      output += chunk.toString("utf8");
      if (output.length > maxOutput * 2) output = output.slice(-maxOutput);
    };
    const child = start();
    const finish = (exitCode: number | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve({ exitCode, timedOut, output: output.slice(-maxOutput) });
    };
    const timer = setTimeout(() => {
      timedOut = true;
      try {
        if (POSIX && child.pid !== undefined)
          process.kill(-child.pid, "SIGKILL");
        else child.kill("SIGKILL");
      } catch {
        // already gone
      }
    }, options.timeoutMs);
    child.stdout.on("data", append);
    child.stderr.on("data", append);
    child.on("error", (error) => {
      output += `\n${error.message}`;
      finish(null);
    });
    child.on("close", (code) => finish(timedOut ? null : code));
  });
}
