/**
 * Counts the operating-system processes the tests start. Off unless `OFS_SPAWN_LOG` names a file:
 * then every launch through `node:child_process` appends one tab-separated line (test file,
 * program, caller `src` or `test`, command and first arguments) to it. Loaded for every test file (vitest.config.ts); it
 * does nothing otherwise. The report: `node scripts/spawn-report.mjs <file>`.
 *
 * Only launches made by the test process itself are seen. A launched program that starts more
 * (the CLI running `git`, a shell running a command) is not counted here.
 */
import type { ChildProcess } from "node:child_process";
import { appendFileSync } from "node:fs";
import { createRequire, syncBuiltinESMExports } from "node:module";
import { basename } from "node:path";
import { expect } from "vitest";

const log = process.env["OFS_SPAWN_LOG"];
type Launched = ChildProcess | Buffer | string | undefined;
type Launch = (...a: unknown[]) => Launched;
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

function record(logFile: string, command: unknown, args: unknown): void {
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
  appendFileSync(
    logFile,
    `${file}\t${program}\t${caller}\t${detail}\t${sites}\n`,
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

/** The same launcher, noting each launch first. */
function counted(logFile: string, original: Launch): Launch {
  return (...a) => {
    record(logFile, a[0], a[1]);
    return original(...a);
  };
}

if (log !== undefined && log !== "") {
  const cp: Launchers = createRequire(import.meta.url)("node:child_process");
  cp.spawn = counted(log, cp.spawn);
  cp.spawnSync = counted(log, cp.spawnSync);
  cp.exec = counted(log, cp.exec);
  cp.execSync = counted(log, cp.execSync);
  cp.execFile = counted(log, cp.execFile);
  cp.execFileSync = counted(log, cp.execFileSync);
  cp.fork = counted(log, cp.fork);
  syncBuiltinESMExports();
}
