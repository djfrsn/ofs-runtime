import { execFile, spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { Readable, Writable } from "node:stream";
import type { ShellArgv } from "./shells.js";

export interface CommandResult {
  /** Exit code, or null when the process was killed (timeout, signal, failure to start). */
  exitCode: number | null;
  timedOut: boolean;
  /** Combined stdout and stderr, truncated to the last `maxOutput` characters. */
  output: string;
  /** Standard output alone, when `stdoutLimit` asked for it: its head, and whether it was longer. */
  stdout?: { text: string; overflow: boolean };
  /**
   * Processor time of the command and every descendant it waited for, user and system, when
   * `cpu` asked for it and the machine can say (`cpu-time.ts`): not on Windows, and not for a
   * command that was killed.
   */
  cpuMs?: number;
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
  /** Measure the processor time of the command's process tree (`CommandResult.cpuMs`). */
  cpu?: boolean;
}

/** A started command: its two output streams are piped, its input is closed. */
type Started = ChildProcess;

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
  const timed = options.cpu === true ? timedShell(command) : undefined;
  return watch(
    () =>
      timed === undefined
        ? spawn(command, {
            cwd: options.cwd,
            env: options.env ?? process.env,
            shell: true,
            detached: POSIX,
            stdio: ["ignore", "pipe", "pipe"],
          })
        : spawn(timed.file, timed.args, {
            cwd: options.cwd,
            env: options.env ?? process.env,
            detached: true,
            stdio: ["ignore", "pipe", "pipe", "pipe"],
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
  const timed =
    options.cpu === true ? timedArgv(argv.file, argv.args) : undefined;
  return watch(
    () =>
      timed === undefined
        ? spawn(argv.file, argv.args, {
            cwd: options.cwd,
            env: options.env ?? process.env,
            windowsVerbatimArguments: argv.verbatim === true,
            detached: POSIX,
            stdio: ["ignore", "pipe", "pipe"],
          })
        : spawn(timed.file, timed.args, {
            cwd: options.cwd,
            env: options.env ?? process.env,
            detached: true,
            stdio: ["ignore", "pipe", "pipe", "pipe"],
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
    const times = readTimes(child.stdio[3]);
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
      const cpuMs = timedOut ? undefined : times();
      if (cpuMs !== undefined) result.cpuMs = cpuMs;
      resolve(result);
    };
    const timer = setTimeout(() => {
      timedOut = true;
      stop(child);
    }, options.timeoutMs);
    const onAbort = (): void => stop(child);
    if (options.signal?.aborted) onAbort();
    else options.signal?.addEventListener("abort", onAbort, { once: true });
    child.stdout?.on("data", append);
    child.stdout?.on("data", keep);
    child.stderr?.on("data", append);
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

// ---------------------------------------------------------------------------
// The processor time of a command's process tree
// ---------------------------------------------------------------------------

/**
 * The processor time of a command's whole process tree (D-work-pool-9).
 *
 * Node reports nothing for a child: `process.resourceUsage()` covers the calling process only.
 * On macOS and Linux the command is therefore run by a shell that prints `times` to a pipe of
 * its own (file descriptor 3) after the command ended: the kernel's sum of user and system time
 * over every descendant that was waited for. It costs no sampling. A process that detached
 * itself is not in the sum, a command that ends its shell (`exec`, `exit`) or is killed prints
 * nothing, and Windows has no such shell: there the time is not known.
 */
/** A program and its arguments. */
interface Argv {
  file: string;
  args: string[];
}

const SH = "/bin/sh";
/** After the command: its status kept, the times printed to descriptor 3, which the command never sees. */
const AFTER = '__ofs_status=$?; times >&3; exit "$__ofs_status"';

/**
 * A watch inside the command's process group, for a command whose starter may be killed where
 * it cannot hand a signal on (SIGKILL, or a kill of the starter's own group, which the command
 * is not in). It reads descriptor 4, which only the starter holds open: when the starter is
 * gone, however it went, the read ends, and the watch ends the group, asking first. The
 * signals the group is sent do not end the watch itself.
 */
const WATCH =
  "(trap '' INT TERM HUP; read -r _ <&4; kill -TERM -$$; sleep 2; kill -KILL -$$) " +
  "3>&- >/dev/null 2>&1 & __ofs_watch=$!; ";
/** After a watched command: the watch is ended before the times are printed. */
const AFTER_WATCHED =
  '__ofs_status=$?; kill -KILL "$__ofs_watch" 2>/dev/null; times >&3; exit "$__ofs_status"';

/**
 * With `outlive`, the shell is not ended by a signal sent to the command's whole process group:
 * it waits for the command, so the command's own exit code and its times are still reported. The
 * signals are caught, not ignored, so the command itself starts with their default. The shell
 * outlives a signal, never its starter: the watch above ends the group when the starter is gone,
 * so the starter must open descriptor 4 as a pipe and keep its end.
 */
function wrapped(run: string, outlive: boolean): string {
  return outlive
    ? `trap : INT TERM HUP; ${WATCH}${run} 3>&- 4<&-; ${AFTER_WATCHED}`
    : `${run} 3>&-; ${AFTER}`;
}

/** How to run a shell command line so that its tree's times are printed; undefined on Windows. */
export function timedShell(command: string, outlive = false): Argv | undefined {
  if (process.platform === "win32") return undefined;
  // `eval` runs the line in this shell, as `sh -c <line>` would: no process is added.
  return {
    file: SH,
    args: ["-c", wrapped('eval "$1"', outlive), "sh", command],
  };
}

/** How to run a program with arguments the same way; undefined on Windows. */
export function timedArgv(
  file: string,
  args: readonly string[],
  outlive = false,
): Argv | undefined {
  if (process.platform === "win32") return undefined;
  return {
    file: SH,
    args: ["-c", wrapped('"$@"', outlive), "sh", file, ...args],
  };
}

/** `0m1.230s` or `1m0,5s` as milliseconds. */
function span(text: string): number | undefined {
  const match = /^(\d+)m(\d+(?:[.,]\d+)?)s$/.exec(text);
  if (!match) return undefined;
  const seconds =
    Number(match[1]) * 60 + Number((match[2] ?? "").replace(",", "."));
  return Number.isFinite(seconds) ? seconds * 1000 : undefined;
}

/**
 * What `times` printed, as the milliseconds of the shell's children (its second line: user and
 * system). Undefined when the text is not that.
 */
export function parseTimes(text: string): number | undefined {
  const lines = text.trim().split("\n");
  const [user, system] = (lines[1] ?? "").trim().split(/\s+/);
  const u = span(user ?? "");
  const s = span(system ?? "");
  return u === undefined || s === undefined ? undefined : Math.round(u + s);
}

/** Collects what the shell prints on its times pipe; the reader gives the milliseconds at the end. */
export function readTimes(
  pipe: Readable | Writable | null | undefined,
): () => number | undefined {
  if (pipe === null || pipe === undefined || !("read" in pipe))
    return () => undefined;
  let text = "";
  pipe.on("data", (chunk: Buffer) => {
    if (text.length < 4096) text += chunk.toString("utf8");
  });
  return () => parseTimes(text);
}
