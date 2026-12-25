/**
 * A fake `gh` for the delivery tests: a program that records every call and answers with
 * what the test scripted. No test ever calls the real GitHub CLI or reaches the network.
 *
 * It is a shell script (`fake-gh-shell.ts`), which starts several times faster than `node`. On
 * Windows it is what the rest of this file makes, a node script, and `fake-gh-shell.test.ts` holds both to
 * the same answers and records.
 *
 * There the program on `PATH` is this process's own `node`, copied under the name the
 * runtime looks up, and the script runs as a preload (`NODE_OPTIONS=--require`), so the same
 * mechanism works on Windows, where a file without `.exe` cannot be started and a `.cmd` cannot
 * be spawned without a shell. The preload runs before node looks at its entry point, records the
 * arguments and exits, so the subcommand (`pr`, `auth`, …) is never read as a script.
 *
 * The test passes `NODE_OPTIONS` and the two `OFS_FAKE_GH_*` names through
 * `commands.env.pass`, so they reach the environment of the commands the runtime runs.
 */
import { createHash } from "node:crypto";
import {
  appendFileSync,
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { shellGh } from "./fake-gh-shell.js";

/** One recorded call of the fake `gh`: its arguments, in order. */
export interface GhCall {
  args: string[];
  cwd: string;
  /** Which scripted reply answered it (-1 when none did). */
  reply: number;
  /**
   * The identity variables of the process's environment, so a test can say what the runtime gave
   * this one `gh` and what it did not (docs/delivery.md). Only these names are recorded.
   */
  env: {
    GH_TOKEN?: string | undefined;
    GH_HOST?: string | undefined;
    GITHUB_TOKEN?: string | undefined;
  };
}

/** One line of the fake's log, parsed where it enters the test. */
const GhCallLine: z.ZodType<GhCall> = z.object({
  args: z.array(z.string()),
  cwd: z.string(),
  reply: z.number(),
  env: z.object({
    GH_TOKEN: z.string().optional(),
    GH_HOST: z.string().optional(),
    GITHUB_TOKEN: z.string().optional(),
  }),
});

/**
 * A folder with a link to everything `dir` holds except `gh`. On Linux `gh` lives in `/usr/bin`
 * beside `git` and `sh`, so leaving that folder out of `PATH` would take them away too.
 */
function shadowWithoutGh(dir: string, into: string): string {
  mkdirSync(into, { recursive: true });
  for (const name of readdirSync(dir)) {
    if (name === "gh") continue;
    try {
      symlinkSync(join(dir, name), join(into, name));
    } catch {
      // A name that cannot be linked is one the test does not run.
    }
  }
  return into;
}

/**
 * `PATH` without a `gh`, so a test can run the runtime without one: a folder that holds one is
 * left out on Windows and replaced by its shadow elsewhere.
 */
function pathWithoutGh(shadows: string): string {
  const windows = process.platform === "win32";
  const names = windows ? ["gh.exe", "gh.cmd", "gh.bat"] : ["gh"];
  const out: string[] = [];
  for (const dir of (process.env["PATH"] ?? "").split(delimiter)) {
    if (dir === "") continue;
    if (!names.some((n) => existsSync(join(dir, n)))) out.push(dir);
    else if (!windows)
      out.push(shadowWithoutGh(dir, join(shadows, String(out.length))));
  }
  return out.join(delimiter);
}

/** What the fake answers one subcommand with. */
export interface GhReply {
  /** The first words of the call this reply is for, e.g. `["pr", "create"]`. */
  match: string[];
  stdout?: string;
  stderr?: string;
  exitCode?: number;
  /** Writes this file into the folder the call names with `--dir`, as `gh run download` does. */
  download?: { name: string; text: string };
  /** Answers only once there is a file of this path: the call lasts until a test writes it. */
  until?: string;
  /** Never answers: the call lasts until it is ended. */
  hangs?: boolean;
  /**
   * Answer with this once; a later call that matches falls through to the next reply. This is how
   * a test says "no pull request yet, and one after it was opened".
   */
  once?: boolean;
}

export interface FakeGh {
  /** Folder to put in front of `PATH`. */
  bin: string;
  /** The names a test adds to `commands.env.pass` so the fake is found and answers. */
  passNames: string[];
  /** The environment the CLI is run with (its `PATH` has `bin` in front). */
  env: NodeJS.ProcessEnv;
  /** Every call recorded so far, in order. */
  calls: () => GhCall[];
  /** Replaces the scripted replies. */
  script: (replies: readonly GhReply[]) => void;
}

/**
 * The log line `script()` writes when a test replaces the replies. A one-shot reply is counted as
 * used only from the newest script on, so re-scripting between the phases of a test ("the
 * extension is missing, and installed on the next attempt") does not read the indices of the
 * script before it as used.
 */
const SCRIPT_MARK = -2;

const PRELOAD = `
const { appendFileSync, existsSync, readFileSync } = require("node:fs");
// node resolves the subcommand as its entry point, so argv[1] is an absolute path ending in it.
const entry = process.argv[1];
// Any other node process this environment reaches (npm, a tool) runs a real script file and is
// left alone: only a "script" that does not exist is a gh subcommand.
if (entry === undefined || /\\.(c|m)?js$/.test(entry) || existsSync(entry)) return;
const args = process.argv.slice(1).map((a, i) => (i === 0 ? a.split(/[\\\\/]/).pop() : a));
const log = process.env.OFS_FAKE_GH_LOG;
const replies = JSON.parse(readFileSync(process.env.OFS_FAKE_GH_SCRIPT, "utf8"));
// Which one-shot replies were used already: the log says, so the fake keeps no other state.
// Only the calls since the newest script count (the ${SCRIPT_MARK} line a test writes).
const logged = readFileSync(log, "utf8").split("\\n").filter(Boolean).map((l) => JSON.parse(l).reply);
const used = logged.slice(logged.lastIndexOf(${SCRIPT_MARK}) + 1);
const index = replies.findIndex(
  (r, i) => r.match.every((word, k) => args[k] === word) && !(r.once && used.includes(i)),
);
const reply = replies[index];
// The identity variables of this process, so a test can see what this one gh was given.
const env = {};
for (const name of ["GH_TOKEN", "GH_HOST", "GITHUB_TOKEN"])
  if (process.env[name] !== undefined) env[name] = process.env[name];
appendFileSync(log, JSON.stringify({ args, cwd: process.cwd(), reply: index, env }) + "\\n");
if (reply === undefined) {
  process.stderr.write("fake gh: no scripted reply for: " + args.join(" ") + "\\n");
  process.exit(9);
}
if (reply.hangs) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
while (reply.until && !existsSync(reply.until))
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
if (reply.download) {
  const { mkdirSync, writeFileSync } = require("node:fs");
  const dir = args[args.indexOf("--dir") + 1];
  mkdirSync(dir, { recursive: true });
  writeFileSync(require("node:path").join(dir, reply.download.name), reply.download.text);
}
if (reply.stdout) process.stdout.write(reply.stdout);
if (reply.stderr) process.stderr.write(reply.stderr);
process.exit(reply.exitCode ?? 0);
`;

/**
 * node under another name: always a copy, never a hard link. A hard link is the same file as
 * the machine's own `node`, so whatever is done to the link (a change of mode, an attribute the
 * system sets on a program it starts under a new name) is done to that `node` too. On one macOS
 * machine `node` itself was killed at every start after a day of runs with a link.
 */
function copyNode(target: string): void {
  if (existsSync(target)) return;
  // Written under a name of this process and then renamed, so no other worker of the run ever
  // starts a half-written program. The copy is a clone where the file system has them.
  const own = `${target}.${process.pid}.tmp`;
  copyFileSync(process.execPath, own, constants.COPYFILE_FICLONE);
  chmodSync(own, 0o755);
  try {
    renameSync(own, target);
  } catch (error) {
    rmSync(own, { force: true });
    // Another worker put its copy there first (a rename over a program in use fails on Windows).
    if (!existsSync(target)) throw error;
  }
}

/** Where this checkout's fake `gh` stays between runs; `npm ci` removes it with the packages. */
const KEPT = fileURLToPath(
  new URL("../../node_modules/.cache/ofs-fake-gh", import.meta.url),
);

/**
 * The folder holding the one fake `gh` of this checkout for this `node`, so every test of every
 * run starts the same file. Another `node` (its path, size or time) gets a folder of its own.
 *
 * It is not one per test or per run: a macOS machine assesses a program the first time it starts
 * at a path it has not seen, and for a copy of `node` that took 10 to 20 CPU seconds of
 * `syspolicyd` per test file, which every test file running beside it paid for in start-up time
 * (decision 380), and 0.7 s of the first test of each run (639).
 */
let sharedBin: string | undefined;
function sharedGhBin(): string {
  if (sharedBin !== undefined) return sharedBin;
  const { size, mtimeMs } = statSync(process.execPath);
  const node = createHash("sha256")
    .update(JSON.stringify([process.execPath, size, mtimeMs]))
    .digest("hex");
  const bin = join(KEPT, node.slice(0, 16));
  mkdirSync(bin, { recursive: true });
  try {
    copyNode(join(bin, process.platform === "win32" ? "gh.exe" : "gh"));
  } catch (error) {
    // Another worker made it between the check and the copy.
    if (!existsSync(join(bin, process.platform === "win32" ? "gh.exe" : "gh")))
      throw error;
  }
  sharedBin = bin;
  return bin;
}

/**
 * Puts a fake `gh` in `dir/bin` and returns what a test needs to run the CLI with it.
 * `found: false` leaves the folder without a `gh`, which is how "gh is missing" is tested.
 */
export function fakeGh(
  dir: string,
  replies: readonly GhReply[],
  options: { found?: boolean } = {},
): FakeGh {
  const found = options.found !== false;
  if (found && process.platform !== "win32") return shellGh(dir, replies);
  // With a `gh`: the shared folder. Without one: an empty folder of the test's own.
  const bin = found ? sharedGhBin() : join(dir, "bin");
  mkdirSync(bin, { recursive: true });
  const preload = join(dir, "fake-gh.cjs");
  const script = join(dir, "fake-gh.json");
  const log = join(dir, "fake-gh.log");
  writeFileSync(preload, PRELOAD);
  writeFileSync(script, JSON.stringify(replies));
  writeFileSync(log, "");
  // Without a fake `gh`, the real one must not be found either: the parts of `PATH` that hold
  // one are left out, so the test is the same on a machine that has the GitHub CLI installed.
  const path = found
    ? `${bin}${delimiter}${process.env["PATH"] ?? ""}`
    : `${bin}${delimiter}${pathWithoutGh(join(dir, "path"))}`;
  return {
    bin,
    passNames: ["NODE_OPTIONS", "OFS_FAKE_GH_LOG", "OFS_FAKE_GH_SCRIPT"],
    env: {
      PATH: path,
      Path: path,
      NODE_OPTIONS: `--require=${preload}`,
      OFS_FAKE_GH_LOG: log,
      OFS_FAKE_GH_SCRIPT: script,
    },
    calls: () =>
      readFileSync(log, "utf8")
        .split("\n")
        .filter((line) => line.trim() !== "")
        .map((line) => GhCallLine.parse(JSON.parse(line)))
        .filter((call) => call.reply !== SCRIPT_MARK),
    script: (next) => {
      writeFileSync(script, JSON.stringify(next));
      appendFileSync(
        log,
        `${JSON.stringify({ args: [], cwd: "", reply: SCRIPT_MARK, env: {} })}\n`,
      );
    },
  };
}

/** The scripted answer of `gh pr list` when no pull request of the branch is open. */
export const NO_OPEN_PR: GhReply = {
  match: ["pr", "list"],
  stdout: "[]\n",
};

/** `gh pr list` answering "none yet" once, and the open pull request after that. */
export function noPrThen(
  number: number,
  url: string,
  draft = false,
): GhReply[] {
  return [
    { ...NO_OPEN_PR, once: true },
    {
      match: ["pr", "list"],
      stdout: `${JSON.stringify([{ number, url, isDraft: draft }])}\n`,
    },
  ];
}

/** The scripted answer of `gh pr create`: the URL it prints. */
export function createsPr(url: string): GhReply {
  return { match: ["pr", "create"], stdout: `${url}\n` };
}

/** The scripted answer of `gh pr list` when one pull request of the branch is open. */
export function openPr(number: number, url: string, draft = false): GhReply {
  return {
    match: ["pr", "list"],
    stdout: `${JSON.stringify([{ number, url, isDraft: draft }])}\n`,
  };
}

/** The scripted answer of `gh pr edit`: it prints the pull request's URL. */
export function editsPr(url: string): GhReply {
  return { match: ["pr", "edit"], stdout: `${url}\n` };
}

/** The scripted answer of `gh pr view --json number,state,url` of a parent's pull request. */
export function viewsPr(
  state: "OPEN" | "MERGED" | "CLOSED",
  url = "https://github.com/example/demo-app/pull/1",
  number = 1,
): GhReply {
  return {
    match: ["pr", "view"],
    stdout: `${JSON.stringify({ number, state, url })}\n`,
  };
}

/** The scripted answer of `gh extension list`, with or without the stack extension. */
export function extensionList(withStack: boolean): GhReply {
  const rows = withStack
    ? "gh stack\tgithub/gh-stack\tv0.2.1\n"
    : "gh dash\tdlvhdr/gh-dash\tv4.0.0\n";
  return {
    match: ["extension", "list"],
    stdout: `NAME\tREPO\tVERSION\n${rows}`,
  };
}

/** The scripted answer of `gh stack link`: the stack it printed. */
export function linksStack(
  stack = "https://github.com/example/demo-app/stacks/3",
): GhReply {
  return { match: ["stack", "link"], stdout: `stack: ${stack}\n` };
}

/**
 * Fails any `gh stack` subcommand but `link`. The runtime uses `gh stack link` and nothing else
 * (decision 250): `submit`, `sync`, `push` and `rebase` push every branch of a stack. Put this
 * after `linksStack` so `link` is matched first.
 */
export const NO_OTHER_STACK: GhReply = {
  match: ["stack"],
  stderr:
    "fake gh: the runtime must never run any gh stack subcommand but link\n",
  exitCode: 97,
};

/** Every `gh stack` subcommand the fake was asked for, in order. */
export function stackSubcommands(calls: readonly GhCall[]): string[] {
  return calls.filter((c) => c.args[0] === "stack").map((c) => c.args[1] ?? "");
}
