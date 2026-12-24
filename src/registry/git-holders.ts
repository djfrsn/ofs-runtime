/**
 * Which processes may hold a lock of git, asked of the operating system: the `git` processes of
 * this user with the folder each works in, and the processes that have a file open
 * (D-dead-lock-1). Read from `/proc` on Linux, from `ps` and `lsof` on macOS. Another system, or
 * one of those that does not answer, gives undefined: **not known**, which no caller may take for
 * "none".
 */
import { execFile } from "node:child_process";
import { readdirSync, readFileSync, readlinkSync, statSync } from "node:fs";

/** A running `git`. */
export interface GitProcess {
  pid: number;
  /** The folder it works in; absent when the system does not say. */
  cwd?: string;
}

/** What the system says of its processes. */
export interface Holders {
  /** This user's running `git` processes, but for its daemons, which take no lock. */
  gits: () => Promise<GitProcess[] | undefined>;
  /** This user's processes that have `file` open. */
  openers: (file: string) => Promise<number[] | undefined>;
}

/** `ps` and `lsof` answer in well under a second; one that hangs is no answer. */
const ASK_MS = 10_000;

const GIT_NAME = /^git(?:-.*)?$/;
/**
 * git's daemons stay for hours in a repository they only watch, or in none. The arguments are one
 * line, in which a message can hold any word, so a line that also names a command that writes an
 * index is never taken for one. git starts them as `git fsmonitor--daemon run --detach
 * --ipc-threads=8` and `git credential-cache--daemon <socket>`, each with any number of options.
 */
const DAEMON =
  /\s(?:fsmonitor--daemon run(?:\s+-\S+)*|credential-cache--daemon(?:\s+-\S+)*(?:\s+\S+)?)$/;
const WRITES =
  /\s(?:add|am|apply|checkout|cherry-pick|clean|commit|merge|mv|pull|read-tree|rebase|reset|restore|revert|rm|stash|switch|update-index|worktree)\s/;

/** Whether a process of this name and command line is a git that may take a lock. */
export function mayLock(name: string, args: string): boolean {
  if (!GIT_NAME.test(name)) return false;
  return !DAEMON.test(args) || WRITES.test(args);
}

/** Whether a process is still there. */
function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return !(
      error instanceof Error &&
      "code" in error &&
      error.code === "ESRCH"
    );
  }
}

/** The output of a program; undefined when it did not run to an end of its own or complained. */
function ask(
  file: string,
  args: readonly string[],
): Promise<{ code: number; stdout: string } | undefined> {
  return new Promise((done) => {
    execFile(
      file,
      [...args],
      { timeout: ASK_MS, maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (!error) done({ code: 0, stdout });
        else if (Number.isInteger(error.code) && stderr.trim() === "")
          done({ code: Number(error.code), stdout });
        else done(undefined);
      },
    );
  });
}

/** The processes of an answer of `lsof -F pn`, with the name given for each. */
function lsofNames(stdout: string): Map<number, string> {
  const names = new Map<number, string>();
  let pid = 0;
  for (const line of stdout.split("\n")) {
    if (line.startsWith("p")) pid = Number(line.slice(1));
    else if (line.startsWith("n")) names.set(pid, line.slice(1));
  }
  return names;
}

const LSOF = "/usr/sbin/lsof";

const macos: Holders = {
  gits: async () => {
    const listed = await ask("/bin/ps", ["-xo", "pid=,stat=,ucomm=,args="]);
    if (listed?.code !== 0) return undefined;
    const pids = listed.stdout.split("\n").flatMap((line) => {
      const [, pid, state = "", name = "", args = ""] =
        /^\s*(\d+)\s+(\S+)\s+(\S+)\s+(.*)$/.exec(line) ?? [];
      // Z: it has ended, and holds nothing.
      return !state.startsWith("Z") && mayLock(name, args) ? [Number(pid)] : [];
    });
    if (pids.length === 0) return [];
    const list = pids.join(",");
    // Exits with 1 when one of the processes has ended since; the others are listed all the same.
    const where = await ask(LSOF, [
      "-w",
      "-a",
      "-p",
      list,
      "-d",
      "cwd",
      "-F",
      "pn",
    ]);
    if (where === undefined) return undefined;
    const cwds = lsofNames(where.stdout);
    return pids.flatMap((pid) => {
      const cwd = cwds.get(pid);
      if (cwd !== undefined) return [{ pid, cwd }];
      return alive(pid) ? [{ pid }] : [];
    });
  },
  openers: async (file) => {
    // Exits with 1 when nothing has the file open.
    const found = await ask(LSOF, ["-w", "-F", "pn", "--", file]);
    return found && [...lsofNames(found.stdout).keys()];
  },
};

/** What `read` gives, or undefined when the process ended or does not show it. */
function shown<T>(read: () => T): T | undefined {
  try {
    return read();
  } catch {
    return undefined;
  }
}

/** This user's processes on Linux; undefined without a `/proc`. */
function linuxPids(): number[] | undefined {
  const user = process.geteuid?.();
  return shown(() => readdirSync("/proc"))?.flatMap((name) => {
    if (!/^\d+$/.test(name)) return [];
    const owner = shown(() => statSync(`/proc/${name}`))?.uid;
    return owner === user ? [Number(name)] : [];
  });
}

/** Whether a process has ended and only waits to be collected: it holds nothing. */
function isZombie(pid: number): boolean {
  const stat = shown(() => readFileSync(`/proc/${pid}/stat`, "utf8")) ?? "";
  return /\) Z /.test(stat);
}

const linux: Holders = {
  gits: async () =>
    linuxPids()?.flatMap((pid) => {
      const name = shown(() => readFileSync(`/proc/${pid}/comm`, "utf8"));
      const args = shown(() => readFileSync(`/proc/${pid}/cmdline`, "utf8"));
      const line = (args ?? "").split("\0").join(" ").trim();
      if (name === undefined || !mayLock(name.trim(), line)) return [];
      const cwd = shown(() => readlinkSync(`/proc/${pid}/cwd`));
      if (cwd !== undefined) return [{ pid, cwd }];
      return alive(pid) && !isZombie(pid) ? [{ pid }] : [];
    }),
  openers: async (file) =>
    linuxPids()?.filter((pid) => {
      const open = shown(() => readdirSync(`/proc/${pid}/fd`)) ?? [];
      return open.some(
        (fd) => shown(() => readlinkSync(`/proc/${pid}/fd/${fd}`)) === file,
      );
    }),
};

const unknown: Holders = {
  gits: async () => undefined,
  openers: async () => undefined,
};

/** The processes of this machine, as far as its system shows them. */
export function holdersOf(
  platform: NodeJS.Platform = process.platform,
): Holders {
  if (platform === "darwin") return macos;
  return platform === "linux" ? linux : unknown;
}
