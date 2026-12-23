/**
 * Measures what size of the work pool finishes a batch of processor-bound commands soonest on
 * this machine (docs/work-pool.md), and whether the pool's own learner finds that size.
 *
 *   node scripts/work-pool-bench.mjs [--jobs 32] [--sizes 1,2,4,8] [--iterations 4e8]
 *                                    [--learn <start size>] [--rounds 24] [--entry <main.js>]
 *
 * Each job is `ofs exec -- node -e <a loop of --iterations steps>`: one process that keeps one
 * core busy for a fixed amount of work, as one test file does. For each size, all jobs are
 * started at once on a scratch home whose pool has that many units, and the time until the last
 * one ends is reported, with the machine's load before and after. With `--learn`, the pool is
 * set to learn its size from the start size, the same batch is run `--rounds` times, and the
 * size after each round is printed.
 *
 * It fails nothing, and no check may rest on it: a wall-clock time depends on what else the
 * machine runs. It needs the built modules (`npm run build`, or `--entry` for another build),
 * no model and no network; the scratch homes are removed at the end. Not for Windows, where the
 * pool measures no processor time.
 */
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { availableParallelism, loadavg, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const cores = availableParallelism();
const entry = arg("entry", join(root, "dist", "cli", "main.js"));
const jobs = Number(arg("jobs", "32"));
const iterations = Number(arg("iterations", "4e8"));
const rounds = Number(arg("rounds", "24"));
const learnFrom = arg("learn", undefined);
const sizes = arg("sizes", defaultSizes().join(","))
  .split(",")
  .map(Number)
  .filter((n) => Number.isInteger(n) && n > 0);

/** 1, 2, 4, … up to the cores, then the cores themselves, one and a half and twice as many. */
function defaultSizes() {
  const out = [];
  for (let n = 1; n < cores; n *= 2) out.push(n);
  out.push(cores, Math.round(cores * 1.5), cores * 2);
  return out;
}

const BURN = `let x=0;for(let i=0;i<${iterations};i++){x=(x*31+i)%1000003}`;
const load = () => loadavg()[0].toFixed(1);
const seconds = (ms) => `${(ms / 1000).toFixed(1)} s`;

/** A scratch home whose pool has the given settings; returns its folder. */
async function homeWith(settings) {
  const home = mkdtempSync(join(tmpdir(), "ofs-pool-bench-"));
  const module = pathToFileURL(
    join(dirname(entry), "..", "runtime", "work-pool.js"),
  ).href;
  const { WorkPool } = await import(module);
  WorkPool.open({ OFS_HOME: home }, { settings }).close();
  return home;
}

/** Runs one job through `ofs exec`; resolves with its wall time, from start to end of `ofs`. */
function job(home) {
  const started = performance.now();
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      [
        entry,
        "exec",
        "--name",
        "bench job",
        "--",
        process.execPath,
        "-e",
        BURN,
      ],
      { env: { ...process.env, OFS_HOME: home }, stdio: "ignore" },
    );
    child.on("error", reject);
    child.on("close", (code) =>
      code === 0
        ? resolve(performance.now() - started)
        : reject(new Error(`a job exited with ${code}`)),
    );
  });
}

/** Starts every job at once; resolves with the time until the last ends and the mean of each. */
async function batch(home) {
  const started = performance.now();
  const walls = await Promise.all(
    Array.from({ length: jobs }, () => job(home)),
  );
  return {
    totalMs: performance.now() - started,
    meanMs: walls.reduce((a, b) => a + b, 0) / walls.length,
  };
}

function pool(home) {
  const r = spawnSync(process.execPath, [entry, "pool", "--json"], {
    env: { ...process.env, OFS_HOME: home },
    encoding: "utf8",
  });
  return JSON.parse(r.stdout);
}

/** Milliseconds `node <args>` takes. */
function time(args) {
  const started = performance.now();
  spawnSync(process.execPath, args, { stdio: "ignore" });
  return performance.now() - started;
}

/** The job alone, without the pool, and `ofs exec` of nothing: what one job and the pool cost. */
function alone() {
  const home = mkdtempSync(join(tmpdir(), "ofs-pool-bench-"));
  const env = { ...process.env, OFS_HOME: home };
  const exec = (command) => {
    const started = performance.now();
    spawnSync(process.execPath, [entry, "exec", "--", ...command], {
      env,
      stdio: "ignore",
    });
    return performance.now() - started;
  };
  const nothing = [process.execPath, "-e", "0"];
  const out = {
    jobMs: Math.min(time(["-e", BURN]), time(["-e", BURN])),
    bareMs: Math.min(time(["-e", "0"]), time(["-e", "0"]), time(["-e", "0"])),
    execMs: Math.min(exec(nothing), exec(nothing), exec(nothing)),
  };
  rmSync(home, { recursive: true, force: true });
  return out;
}

async function fixedSizes() {
  process.stdout.write(
    `\n${jobs} jobs at once, each pool size on its own scratch home:\n` +
      "  size   total   jobs/s   mean of a job   load before > after\n",
  );
  const results = [];
  for (const size of sizes) {
    const home = await homeWith({
      units: size,
      size: "fixed",
      weights: "declared",
    });
    const before = load();
    const { totalMs, meanMs } = await batch(home);
    rmSync(home, { recursive: true, force: true });
    results.push({ size, totalMs });
    process.stdout.write(
      `  ${String(size).padStart(4)}  ${seconds(totalMs).padStart(7)}  ${(jobs / (totalMs / 1000)).toFixed(2).padStart(6)}  ${seconds(meanMs).padStart(14)}   ${before} > ${load()}\n`,
    );
  }
  const best = results.toSorted((a, b) => a.totalMs - b.totalMs)[0];
  process.stdout.write(
    `  soonest: size ${best.size} (${seconds(best.totalMs)}); ${cores} cores\n`,
  );
}

async function learning(from) {
  const home = await homeWith({
    units: from,
    size: "learn",
    weights: "declared",
  });
  process.stdout.write(
    `\nlearning from size ${from}, ${rounds} rounds of ${jobs} jobs:\n  round  size after   total   load\n`,
  );
  for (let round = 1; round <= rounds; round += 1) {
    const { totalMs } = await batch(home);
    const status = pool(home);
    process.stdout.write(
      `  ${String(round).padStart(5)}  ${String(status.size).padStart(10)}  ${seconds(totalMs).padStart(6)}   ${load()}\n`,
    );
  }
  process.stdout.write(`  ${pool(home).reason}\n`);
  rmSync(home, { recursive: true, force: true });
}

const cost = alone();
process.stdout.write(
  `work pool bench: ${cores} cores, load ${load()} at the start\n` +
    `  one job alone, without the pool: ${seconds(cost.jobMs)}\n` +
    `  node -e 0: ${cost.bareMs.toFixed(0)} ms; ofs exec -- node -e 0: ${cost.execMs.toFixed(0)} ms (the pool's own cost: ${(cost.execMs - cost.bareMs).toFixed(0)} ms)\n`,
);
if (learnFrom === undefined) await fixedSizes();
else await learning(Number(learnFrom));
