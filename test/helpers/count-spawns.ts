/**
 * Counts the operating-system processes the tests start. Off unless `OFS_SPAWN_LOG` names a file:
 * then every launch through `node:child_process` appends one tab-separated line (test file,
 * program, caller `src` or `test`, command and first arguments) to it. Loaded for every test file (vitest.config.ts); it
 * does nothing otherwise. The report: `node scripts/spawn-report.mjs <file>`.
 * `test/quality/launches.test.ts` turns the same counter on for itself (`countLaunches`).
 *
 * Only launches made by the test process itself are seen. A launched program that starts more
 * (the CLI running `git`, a shell running a command) is not counted here.
 */
import type { ChildProcess } from "node:child_process";
import { appendFileSync, statSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { basename, delimiter, join } from "node:path";
import { promisify } from "node:util";
import { expect } from "vitest";
import { z } from "zod";

const log = process.env["OFS_SPAWN_LOG"];
const WithPath = z.object({ env: z.object({ PATH: z.string() }) });
type Launched = ChildProcess | Buffer | string | undefined;
interface Launch {
  (
    ...a: unknown[]
  ): Launched | Promise<{ stdout: string | Buffer; stderr: string | Buffer }>;
  [promisify.custom]?: Launch;
}
/** The runtime's own sources, as a stack frame names them (a path or a `file:` URL). */
const SRC = `${process.cwd().replaceAll("\\", "/")}/src/`;

/** The first two arguments that are not options (`-c name=value` and `-C dir` are skipped). */
function words(args: string[]): string {
  const kept: string[] = [];
  for (let i = 0; i < args.length && kept.length < 2; i += 1) {
    const arg = args[i] ?? "";
    if (arg === "-c" || arg === "-C") i += 1;
    else if (!arg.startsWith("-")) kept.push(arg.slice(0, 40));
  }
  return kept.join(" ");
}

/**
 * How many seconds ago the program was written, when that is under a minute, else `-`. A program
 * written moments ago is assessed by the operating system on its first start (a macOS machine
 * checks its code signature), which costs far more than starting one it already knows.
 */
function freshness(program: string, path: string): string {
  const candidates = program.includes("/")
    ? [program]
    : path.split(delimiter).map((dir) => join(dir, program));
  for (const candidate of candidates) {
    try {
      const age = (Date.now() - statSync(candidate).birthtimeMs) / 1000;
      return age < 60 ? age.toFixed(1) : "-";
    } catch {
      // Not there: the next folder of the path.
    }
  }
  return "-";
}

function record(
  logFile: string,
  command: unknown,
  args: unknown,
  path: string,
): void {
  const file = (expect.getState().testPath ?? "?").replace(
    /^.*[\\/]test[\\/]/,
    "",
  );
  const first = Array.isArray(args) ? words(args.map(String)) : "";
  const text = String(command);
  // Who asked: the runtime under test (`src/`), or the test's own setup and checks.
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = 60;
  const stack = new Error().stack ?? "";
  Error.stackTraceLimit = limit;
  const caller = stack.includes(SRC) ? "src" : "test";
  // The first six frames of the runtime's own code, as `file:line`, innermost first.
  const sites = stack
    .split("\n")
    .filter((line) => line.includes(SRC))
    .slice(0, 6)
    .map((line) =>
      line.slice(line.indexOf(SRC) + SRC.length).replace(/:\d+\)?$/, ""),
    )
    .join(" < ");
  const program = basename(text.split(" ")[0] ?? "").replace(/\.exe$/i, "");
  const detail = `${text.slice(0, 60)} ${first}`.replace(/[\t\r\n]+/g, " ");
  const fresh = freshness(text.split(" ")[0] ?? "", path);
  appendFileSync(
    logFile,
    `${file}\t${program}\t${caller}\t${detail}\t${sites}\t${fresh}\n`,
  );
}

/** The launchers of `node:child_process`, as far as this file treats them alike. */
interface Launchers {
  spawn: Launch;
  spawnSync: Launch;
  exec: Launch;
  execSync: Launch;
  execFile: Launch;
  execFileSync: Launch;
  fork: Launch;
}

/** The `PATH` a launch will search: the one in its `env` option, else this process's. */
function pathOf(args: unknown[]): string {
  for (const x of args) {
    const found = WithPath.safeParse(x);
    if (found.success) return found.data.env.PATH;
  }
  return process.env["PATH"] ?? "";
}

/** The same launcher, noting each launch first. */
function counted(logFile: string, original: Launch): Launch {
  const wrap =
    (fn: Launch): Launch =>
    (...a) => {
      record(logFile, a[0], a[1], pathOf(a));
      return fn(...a);
    };
  const launch = wrap(original);
  // Node's custom exec/execFile promises return { stdout, stderr } and expose the
  // child. Without the hook, promisify would resolve to stdout alone.
  const custom = original[promisify.custom];
  if (custom) {
    Object.defineProperty(launch, promisify.custom, {
      value: wrap(custom),
    });
  }
  return launch;
}

/** Appends a line to `logFile` for every launch of this process from now on. */
export function countLaunches(logFile: string): void {
  const cp: Launchers = createRequire(import.meta.url)("node:child_process");
  cp.spawn = counted(logFile, cp.spawn);
  cp.spawnSync = counted(logFile, cp.spawnSync);
  cp.exec = counted(logFile, cp.exec);
  cp.execSync = counted(logFile, cp.execSync);
  cp.execFile = counted(logFile, cp.execFile);
  cp.execFileSync = counted(logFile, cp.execFileSync);
  cp.fork = counted(logFile, cp.fork);
  syncBuiltinESMExports();
}

if (log !== undefined && log !== "") countLaunches(log);
