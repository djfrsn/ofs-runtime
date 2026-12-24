import { execFile, spawn, type ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { delimiter, dirname, isAbsolute, join } from "node:path";
import { StringDecoder } from "node:string_decoder";
import type { Readable, Writable } from "node:stream";
import { pathToFileURL } from "node:url";
import { CLI_ENTRY, ofsHome, ownCliFolder } from "./home.js";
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
  /**
   * Keep standard output apart too, up to this many characters (a poll trigger reads its items
   * from it, `findings.ts` its findings).
   */
  stdoutLimit?: number | undefined;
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
 * choose one. A command stage does (`runShellCommand`). On macOS and Linux neither outlives the
 * process that started it, however that process ended (`WATCH`).
 */
export function runCommand(
  command: string,
  options: CommandOptions,
): Promise<CommandResult> {
  return watch(
    () =>
      POSIX
        ? startWatched({ file: SH, args: ["-c", command] }, options)
        : spawn(command, {
            cwd: options.cwd,
            env: options.env ?? process.env,
            shell: true,
            stdio: ["ignore", "pipe", "pipe"],
          }),
    options,
  );
}

/**
 * Runs a command stage's command: the shell the factory named is the program and the command is
 * one argument to it (`sh -c <command>`), never `spawn(..., { shell: true })`. Otherwise it is
 * run and stopped exactly as a check is.
 *
 * A program given by its bare name is started directly, without the watch: `shellArgv` gives
 * one for a shell this machine does not have, and the start then fails naming it.
 */
export function runShellCommand(
  argv: ShellArgv,
  options: CommandOptions,
): Promise<CommandResult> {
  return watch(
    () =>
      POSIX && isAbsolute(argv.file)
        ? startWatched(argv, options)
        : spawn(argv.file, argv.args, {
            cwd: options.cwd,
            env: options.env ?? process.env,
            windowsVerbatimArguments: argv.verbatim === true,
            detached: POSIX,
            stdio: ["ignore", "pipe", "pipe"],
          }),
    options,
  );
}

/**
 * Starts a program under the watch: inside the shell that prints its times when they are asked
 * for (descriptor 3 brings them), else as the started process itself, so that a signal which
 * ends it is seen as one. Descriptor 4 is the pipe the watch reads.
 */
function startWatched(program: Argv, options: CommandOptions): Started {
  const timed = options.cpu === true;
  const { file, args } = timed ? timedArgv(program) : guardedArgv(program);
  const child = spawn(file, args, {
    cwd: options.cwd,
    env: options.env ?? process.env,
    detached: true,
    stdio: ["ignore", "pipe", "pipe", "pipe", "pipe"],
  });
  const pipe = child.stdio[4];
  if (!timed && pipe && "end" in pipe) {
    // The watch may be gone already, killed with the group at the timeout.
    pipe.on("error", () => {});
    child.once("exit", () => pipe.end("\n"));
  }
  return child;
}

/** Collects the output of a started command and kills it at the timeout. */
function watch(
  start: () => Started,
  options: CommandOptions,
): Promise<CommandResult> {
  const maxOutput = options.maxOutput ?? 16_000;
  let child: Started;
  try {
    writeOwnCli(options.env ?? process.env);
    child = start();
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return Promise.resolve({ exitCode: null, timedOut: false, output: why });
  }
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
      const cpuMs = timedOut || options.cpu !== true ? undefined : times();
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
// The `ofs` a command finds
// ---------------------------------------------------------------------------

const quotedForSh = (path: string): string =>
  `'${path.replaceAll("'", String.raw`'\''`)}'`;

interface CliFile {
  name: string;
  text: string;
}

/** The files of the folder: `ofs` for a POSIX shell, and on Windows `ofs.cmd` for the others. */
function ownCliFiles(): CliFile[] {
  const node = process.execPath;
  const ofs = {
    name: "ofs",
    text: `#!/bin/sh\nexec ${quotedForSh(node)} ${quotedForSh(CLI_ENTRY)} "$@"\n`,
  };
  if (POSIX) return [ofs];
  // `cmd` reads a batch file in the machine's old code page, so a path with any other letter
  // must not stand in it: the CLI's goes into a module as a URL, which is ASCII, and a Node in
  // such a folder is the one on the PATH.
  const program = /^[\x20-\x7e]+$/.test(node)
    ? `"${node.replaceAll("%", "%%")}"`
    : "node";
  return [
    ofs,
    { name: "ofs.cmd", text: `@${program} "%~dp0ofs.mjs" %*\r\n` },
    {
      name: "ofs.mjs",
      text: `await import(${JSON.stringify(pathToFileURL(CLI_ENTRY).href)});\n`,
    },
  ];
}

/**
 * Writes the folder with the runtime's own `ofs` when `env` has it first on its path and it is
 * not there: beside its place and then renamed, so a folder that is there is whole.
 */
function writeOwnCli(env: NodeJS.ProcessEnv): void {
  const path = Object.keys(env).find((name) => name.toUpperCase() === "PATH");
  const first = path === undefined ? undefined : env[path]?.split(delimiter)[0];
  const folder = ownCliFolder(ofsHome(env));
  if (folder === undefined || first !== folder || existsSync(folder)) return;
  mkdirSync(dirname(folder), { recursive: true });
  const made = mkdtempSync(`${folder}.`);
  try {
    for (const { name, text } of ownCliFiles())
      writeFileSync(join(made, name), text, { mode: 0o755 });
    renameSync(made, folder);
  } catch (error) {
    rmSync(made, { recursive: true, force: true });
    // Another process put the same folder there first.
    if (!existsSync(folder)) throw error;
  }
}

// ---------------------------------------------------------------------------
// The watch on a command, and the processor time of its process tree
// ---------------------------------------------------------------------------

/** A program and its arguments. */
interface Argv {
  file: string;
  args: readonly string[];
}

const SH = "/bin/sh";

/**
 * A watch inside the command's process group, for a command whose starter may be killed where
 * it cannot hand a signal on (SIGKILL, or a kill of the starter's own group, which the command
 * is not in). It reads descriptor 4, which only the starter holds open: when the starter is
 * gone, however it went, the read ends, and the watch ends the group, asking first. The
 * signals the group is sent do not end the watch itself. It tells the shell around the command
 * first (USR1), so that one leaves the watch to finish: what the command started may still be
 * there when the command itself has ended.
 */
const WATCH =
  "__ofs_gone=; trap '__ofs_gone=1' USR1; " +
  "(trap '' INT TERM HUP; read -r _ <&4; kill -USR1 $$; kill -TERM -$$; sleep 2; kill -KILL -$$) " +
  "3>&- >/dev/null 2>&1 & __ofs_watch=$!; ";
/**
 * After the command: its status kept, the watch ended (or, when the starter is gone, waited for:
 * it kills this shell with the rest of the group; twice, as a signal ends the first wait), and
 * the times printed to descriptor 3, which the command never sees.
 */
const AFTER =
  '__ofs_status=$?; if [ -n "$__ofs_gone" ]; then wait; wait; fi; ' +
  'kill -KILL "$__ofs_watch" 2>/dev/null; times >&3; exit "$__ofs_status"';

/**
 * How to run a program so that it does not outlive its starter and the processor time of its
 * tree is printed; undefined on Windows. The starter opens descriptors 3 and 4 as pipes, keeps
 * its end of 4, and starts this in a process group of its own.
 *
 * The shell is not ended by a signal sent to the whole group: it waits for the command, so the
 * command's own exit code and its times are still reported. The signals are caught, not
 * ignored, so the command itself starts with their default.
 *
 * The times (D-work-pool-9): Node reports nothing for a child, `process.resourceUsage()` covers
 * the calling process only. The shell's `times` is the kernel's sum of user and system time over
 * every descendant that was waited for, and costs no sampling. A process that detached itself is
 * not in the sum, a command that is killed with its group prints nothing, and Windows has no
 * such shell: there the time is not known.
 */
export function watchedArgv(
  file: string,
  args: readonly string[],
): Argv | undefined {
  return POSIX ? timedArgv({ file, args }) : undefined;
}

/** The program in a shell that keeps the watch and prints the times (`watchedArgv`). */
function timedArgv({ file, args }: Argv): Argv {
  const script = `trap : INT TERM HUP; ${WATCH}"$@" 3>&- 4<&-; ${AFTER}`;
  return { file: SH, args: ["-c", script, "sh", file, ...args] };
}

/**
 * The program under the watch alone, for a command whose times nobody asks for. The shell
 * becomes the program (`exec`), so the starter sees how it ended: a shell around it reports a
 * signal as 128 plus its number, which is also what `exit 143` gives. The watch is told by a
 * line on descriptor 4 that the program ended; an end of the pipe without one means that the
 * starter is gone. It is started from a shell that ends at once, so it is no child of the
 * program, which may wait for all of its children.
 */
function guardedArgv({ file, args }: Argv): Argv {
  const script =
    "( (trap '' INT TERM HUP; read -r _ <&4 || " +
    "{ kill -TERM -$$; sleep 2; kill -KILL -$$; }) 3>&- >/dev/null 2>&1 & ); " +
    'exec "$@" 3>&- 4<&-';
  return { file: SH, args: ["-c", script, "sh", file, ...args] };
}

/**
 * The same for a shell command line. It has a shell of its own: a line that ends its shell
 * (`exit`, `exec`) would otherwise end the one around it and leave the watch, whose pipe the
 * starter then waits on for ever.
 */
export function watchedShell(command: string): Argv | undefined {
  return watchedArgv(SH, ["-c", command]);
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
