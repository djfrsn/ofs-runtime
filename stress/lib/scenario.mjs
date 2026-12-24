/**
 * What every scenario of this folder has in common (docs/stress.md): its size and its seed come
 * from the environment and are printed, everything it makes is in one temp folder and is gone at
 * the end, and it ends with one line that says what broke and how to run it again.
 *
 *   OFS_STRESS_SEED    the seed; without it one is chosen and printed
 *   OFS_STRESS_BUILD   the folder of the build to test; default `dist/` of this checkout
 *   OFS_STRESS_KEEP    `1`: leave the temp folder where it is, to look into it
 */
import { randomInt } from "node:crypto";
import { existsSync, mkdtempSync, realpathSync, rmSync } from "node:fs";
import { availableParallelism, loadavg, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { endAll, startedUnder } from "./processes.mjs";
import { randomFrom } from "./random.mjs";
import { lastWords } from "./report.mjs";

export const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
const dist = resolve(process.env.OFS_STRESS_BUILD ?? join(root, "dist"));
export const entry = join(dist, "cli", "main.js");

/** A module of the build, by its path under it. */
export const built = (path) => import(pathToFileURL(join(dist, path)).href);

/** A whole number of at least 1 from the environment. */
function sizeOf(name, fallback) {
  const given = process.env[name];
  if (given === undefined || given === "") return fallback;
  const value = Number(given);
  if (!Number.isInteger(value) || value < 1)
    throw new Error(`${name} must be a whole number of at least 1`);
  return value;
}

/** The value of `--<name> <number>`: a limit, which `guarantees.yaml` gives. */
export function limitOf(name) {
  const at = process.argv.indexOf(`--${name}`);
  const value = Number(process.argv[at + 1]);
  if (at === -1 || !Number.isFinite(value))
    throw new Error(`--${name} <number> is missing: guarantees.yaml gives it`);
  return value;
}

export const say = (line) => process.stdout.write(`${line}\n`);

/**
 * Runs `work`, which gives the problems it found, each a sentence. `sizes` holds the names of its
 * environment variables with their defaults. Exits 0 when there is no problem.
 */
export async function scenario(name, sizes, work) {
  if (process.platform === "win32")
    throw new Error(`${name}: the scenarios run on macOS and Linux only`);
  if (!existsSync(entry))
    throw new Error(`${entry} is missing: run \`npm run build\` first`);
  const size = Object.fromEntries(
    Object.entries(sizes).map(([key, fallback]) => [
      key,
      sizeOf(key, fallback),
    ]),
  );
  const seed = sizeOf("OFS_STRESS_SEED", randomInt(1, 2 ** 31));
  const settings = { OFS_STRESS_SEED: seed, ...size };
  const again = `${Object.entries(settings)
    .map(([key, value]) => `${key}=${value}`)
    .join(" ")} node guarantees/check.mjs --only ${name}`;
  say(`${name}: seed ${seed}. Run again: ${again}`);
  say(
    `  node ${process.version}, ${process.platform}, ${availableParallelism()} cores, load ${loadavg()[0].toFixed(1)}`,
  );
  // The real path (macOS: /private/var/...): a factory's store is found by its folder.
  const dir = realpathSync.native(
    mkdtempSync(join(tmpdir(), `ofs-stress-${name}-`)),
  );
  let problems;
  try {
    problems = await work({ dir, size, random: randomFrom(seed) });
  } finally {
    await endAll(startedUnder(dir));
    if (process.env.OFS_STRESS_KEEP === "1") say(`  kept: ${dir}`);
    else rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
  }
  for (const problem of problems) say(`  broken: ${problem}`);
  if (problems.length === 0) say(`${name}: kept`);
  // The checker quotes the last line of standard error in its finding.
  else process.stderr.write(`${lastWords(problems, settings)}\n`);
  process.exitCode = problems.length === 0 ? 0 : 1;
}
