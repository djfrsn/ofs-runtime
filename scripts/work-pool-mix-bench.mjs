/**
 * Measures how the work pool serves a mix of heavy and light commands (docs/work-pool.md, "While
 * a heavy command cannot start anyway"): the time until all are done, the units that stood idle
 * while a command waited, and how long commands waited.
 *
 *   node scripts/work-pool-mix-bench.mjs [--seed 1] [--size 36] [--heavy 6] [--light 150]
 *                                        [--heavy-seconds 120-240] [--within 300]
 *                                        [--entry <main.js>]
 *
 * Each command is an `ofs exec` on a scratch home: heavy ones of 15 units that take
 * `--heavy-seconds`, and light ones of 1 unit that take 5 to 25 s. The heavy ones ask 5 s apart,
 * the light ones within the first `--within` seconds. The seed decides when each asks and what it takes, and the twenty
 * earlier runs of each kind that the pool is given at the start, so two builds (`--entry`) get the
 * same mix. The commands sleep: this measures the order the pool gives, not what the commands
 * would take from each other, and it does not depend on what else the machine runs.
 *
 * It takes as long as the mix does, about ten minutes. It fails nothing, needs the built modules
 * (`npm run build`), no model and no network, and removes its home at the end.
 */
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i === -1 ? fallback : process.argv[i + 1];
}

const entry = arg("entry", join(root, "dist", "cli", "main.js"));
const size = Number(arg("size", "36"));
const counts = {
  heavy: Number(arg("heavy", "6")),
  light: Number(arg("light", "150")),
};
const heavyMs = arg("heavy-seconds", "120-240")
  .split("-")
  .map((seconds) => Number(seconds) * 1000);
const KINDS = {
  heavy: { units: 15, ms: heavyMs },
  light: { units: 1, ms: [5_000, 25_000] },
};
const HEAVY_APART_MS = 5_000;
const LIGHT_WITHIN_MS = Number(arg("within", "300")) * 1000;
/** As many as the pool keeps of one command. */
const EARLIER_RUNS = 20;

/** The same numbers from 0 to 1 for the same seed (mulberry32). */
function seeded(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = seeded(Number(arg("seed", "1")));
const between = ([from, to]) => Math.round(from + random() * (to - from));

/** Prints when it starts, and sleeps. Its time is not in its words: they are its key in the pool. */
const PROGRAM =
  "console.log(Date.now());setTimeout(()=>{},process.env.BENCH_MS)";
const words = (kind) => [process.execPath, "-e", PROGRAM, kind];

/** A scratch home whose pool has seen the earlier runs of each kind. */
async function homeWithRuns() {
  const home = mkdtempSync(join(tmpdir(), "ofs-pool-mix-"));
  const built = (file) =>
    import(pathToFileURL(join(dirname(entry), "..", "runtime", file)).href);
  const { WorkPool } = await built("work-pool.js");
  const { execKey } = await built("work-history.js");
  const settings = { units: size, size: "fixed", weights: "declared" };
  const pool = WorkPool.open({ OFS_HOME: home }, { settings });
  for (const [kind, { ms }] of Object.entries(KINDS))
    for (let i = 0; i < EARLIER_RUNS; i += 1) {
      const key = `exec - ${execKey(words(kind))}`;
      const ask = { kind: "exec", label: kind, key, weight: 1 };
      const held = await pool.enter(ask);
      held.done({ wallMs: between(ms), exitCode: 0 });
    }
  pool.close();
  return home;
}

/** Runs one command when it is its time; resolves with when it asked, started and ended. */
async function run(home, { kind, asksAt, ms }) {
  await sleep(asksAt);
  const { units } = KINDS[kind];
  const env = { ...process.env, OFS_HOME: home, BENCH_MS: String(ms) };
  // Under a command that holds units itself each of these would run at once.
  delete env.OFS_UNITS;
  const asked = Date.now();
  const child = spawn(
    process.execPath,
    [
      entry,
      "exec",
      "--weight",
      String(units),
      "--name",
      kind,
      "--",
      ...words(kind),
    ],
    { env, stdio: ["ignore", "pipe", "ignore"] },
  );
  let out = "";
  child.stdout.on("data", (text) => {
    out += text;
  });
  const code = await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("close", resolve);
  });
  if (code !== 0) throw new Error(`a ${kind} command exited with ${code}`);
  return { kind, units, asked, started: Number(out), ended: Date.now() };
}

const seconds = (ms) => `${(ms / 1000).toFixed(0)} s`;

/** Unit-seconds free while a command waited, and for how long one did. */
function idle(runs) {
  const times = runs
    .flatMap((r) => [r.asked, r.started, r.ended])
    .toSorted((a, b) => a - b);
  let unitMs = 0;
  let waitedMs = 0;
  for (const [i, from] of times.slice(0, -1).entries()) {
    const span = times[i + 1] - from;
    if (!runs.some((r) => r.asked <= from && r.started > from)) continue;
    const used = runs
      .filter((r) => r.started <= from && r.ended > from)
      .reduce((sum, r) => sum + r.units, 0);
    unitMs += (size - used) * span;
    waitedMs += span;
  }
  return { unitSeconds: unitMs / 1000, mean: unitMs / Math.max(1, waitedMs) };
}

const home = await homeWithRuns();
const planned = [
  ...Array.from({ length: counts.heavy }, (_, i) => ({
    kind: "heavy",
    asksAt: i * HEAVY_APART_MS,
    ms: between(KINDS.heavy.ms),
  })),
  ...Array.from({ length: counts.light }, () => ({
    kind: "light",
    asksAt: between([0, LIGHT_WITHIN_MS]),
    ms: between(KINDS.light.ms),
  })),
];
try {
  const runs = await Promise.all(planned.map((one) => run(home, one)));
  const first = Math.min(...runs.map((r) => r.asked));
  const waits = (kind) => {
    const all = runs
      .filter((r) => r.kind === kind)
      .map((r) => r.started - r.asked);
    const mean = all.reduce((a, b) => a + b, 0) / all.length;
    return `longest ${seconds(Math.max(...all))}, mean ${seconds(mean)}`;
  };
  const { unitSeconds, mean } = idle(runs);
  process.stdout.write(
    `${counts.heavy} commands of 15 units and ${counts.light} of 1 in a pool of ${size}, seed ${arg("seed", "1")}\n` +
      `  all done after ${seconds(Math.max(...runs.map((r) => r.ended)) - first)}\n` +
      `  idle while a command waited: ${unitSeconds.toFixed(0)} unit-seconds, ${mean.toFixed(1)} units on average\n` +
      `  waits of the 15-unit commands: ${waits("heavy")}\n` +
      `  waits of the 1-unit commands: ${waits("light")}\n`,
  );
} finally {
  rmSync(home, { recursive: true, force: true });
}
