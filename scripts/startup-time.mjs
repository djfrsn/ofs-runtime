/**
 * Reports what the CLI costs to start: the wall-clock time of `ofs --version`, `ofs --help` and
 * `ofs tasks`, and the number of modules each loads (`scripts/count-modules.mjs`).
 *
 *   node scripts/startup-time.mjs [--runs 7] [--home <dir>]
 *
 * It fails nothing. A wall-clock time depends on the machine's load, so no check may rest on it
 * (docs/quality.md); the module counts are what `test/cli/startup.test.ts` pins. Run this on a
 * quiet machine and report the numbers with the load average it prints.
 *
 * Without `--home` it builds a scratch home in the temp directory: a git checkout of
 * `examples/demo-app`, `examples/sample-factory` registered against it, and three queued tasks,
 * so `ofs tasks` reads a home with a few tasks. No model and no network are needed; the scratch
 * home is removed at the end.
 */
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { loadavg } from "node:os";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const entry = join(root, "dist", "cli", "main.js");
/** `--import` takes a module specifier, so the hook is named as a file URL (Windows: `C:\…`). */
const counter = pathToFileURL(join(root, "scripts", "count-modules.mjs")).href;

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const runs = Number(arg("runs", "7"));

/** Runs `ofs <args>` once and returns the milliseconds it took. */
function time(args, options) {
  const started = performance.now();
  const r = spawnSync(process.execPath, [entry, ...args], options);
  const ms = performance.now() - started;
  if (r.status !== 0)
    process.stderr.write(
      `startup-time: ofs ${args.join(" ")} exited with ${r.status}: ${r.stderr}\n`,
    );
  return ms;
}

/** The modules one run loads, from the counting hook. */
function modules(args, options) {
  const r = spawnSync(
    process.execPath,
    ["--import", counter, entry, ...args],
    options,
  );
  return Number(/count-modules: (\d+)/.exec(r.stderr ?? "")?.[1] ?? NaN);
}

function stats(samples) {
  const sorted = samples.toSorted((a, b) => a - b);
  const at = (q) => sorted[Math.min(sorted.length - 1, Math.floor(q))];
  return {
    min: at(0),
    median: at((sorted.length - 1) / 2),
    max: at(sorted.length - 1),
  };
}

/** A scratch home with a checkout of the demo app and three queued tasks. */
function scratchHome() {
  const dir = mkdtempSync(join(tmpdir(), "ofs-startup-"));
  const home = join(dir, "home");
  const repo = join(dir, "demo-app");
  mkdirSync(home, { recursive: true });
  cpSync(join(root, "examples", "demo-app"), repo, { recursive: true });
  const git = (...args) =>
    spawnSync("git", ["-C", repo, ...args], { stdio: "ignore" });
  git("init", "-q", "-b", "main");
  git(
    "-c",
    "user.name=ofs",
    "-c",
    "user.email=ofs@example.invalid",
    "add",
    "-A",
  );
  git(
    "-c",
    "user.name=ofs",
    "-c",
    "user.email=ofs@example.invalid",
    "-c",
    "commit.gpgsign=false",
    "commit",
    "-qm",
    "demo app",
  );
  const env = { ...process.env, OFS_HOME: home };
  const ofs = (args, cwd = root) =>
    spawnSync(process.execPath, [entry, ...args], {
      env,
      cwd,
      stdio: "ignore",
    });
  ofs([
    "register",
    join(root, "examples", "sample-factory"),
    "--checkout",
    `example/demo-app=${repo}`,
  ]);
  for (let i = 0; i < 3; i++)
    ofs(["run", `startup measurement task ${i}`, "--detach"], repo);
  return { dir, home, repo };
}

const given = arg("home", undefined);
const scratch = given === undefined ? scratchHome() : undefined;
const home = scratch?.home ?? given;
const cwd = scratch?.repo ?? root;
const env = { ...process.env, OFS_HOME: home };
const options = { env, cwd, encoding: "utf8" };

const cases = [
  { what: "node -e 0", args: undefined },
  { what: "ofs --version", args: ["--version"] },
  { what: "ofs --help", args: ["--help"] },
  { what: "ofs tasks", args: ["tasks"] },
];

process.stdout.write(
  `startup-time: node ${process.version} on ${process.platform}, load average ${loadavg()
    .map((l) => l.toFixed(2))
    .join(" ")}, ${runs} runs each\n`,
);
for (const { what, args } of cases) {
  const samples = [];
  for (let i = 0; i < runs; i++) {
    samples.push(
      args === undefined
        ? (() => {
            const started = performance.now();
            spawnSync(process.execPath, ["-e", "0"], options);
            return performance.now() - started;
          })()
        : time(args, options),
    );
  }
  const { min, median, max } = stats(samples);
  const count = args === undefined ? undefined : modules(args, options);
  process.stdout.write(
    `  ${what.padEnd(14)} min ${min.toFixed(0).padStart(5)} ms  median ${median
      .toFixed(0)
      .padStart(5)} ms  max ${max.toFixed(0).padStart(5)} ms${
      count === undefined ? "" : `  modules ${count}`
    }\n`,
  );
}
if (scratch) rmSync(scratch.dir, { recursive: true, force: true });
