/**
 * Many commands of different weights ask for the machine's work pool at once, each an `ofs exec`
 * process, while light commands keep coming without end and some of them are killed
 * (docs/stress.md). The seed decides the weights, the times and which are killed.
 */
import { setTimeout as sleep } from "node:timers/promises";
import { commandLine, makeHome, STEP } from "./lib/home.mjs";
import { mostAtOnce } from "./lib/judge.mjs";
import { marksFile, readMarks, spansOf } from "./lib/marks.mjs";
import { leftAfter, processText } from "./lib/processes.mjs";
import { between, oneOf } from "./lib/random.mjs";
import { built, limitOf, say, scenario } from "./lib/scenario.mjs";

const SIZES = {
  OFS_STRESS_COMMANDS: 48,
  /** The units of the pool. */
  OFS_STRESS_UNITS: 4,
  /** How many of the commands are killed. */
  OFS_STRESS_KILLS: 8,
};
/** The commands ask within this time of the first. */
const ASK_MS = 4000;
/**
 * Light commands in the pool at every moment, for each of its units, and how long each runs: so
 * many, and of such uneven times, that the pool never empties by chance and a wide command goes
 * only when it is its turn.
 */
const LIGHT_PER_UNIT = 3;
const LIGHT_MS = [300, 1500];
/** How long a killed `ofs exec` has for its command to end (docs/cli.md: two seconds). */
const END_MS = 5000;

/** The commands of the seed: weight, running time, when it asks, and when it is killed if it is. */
function plan({ commands, units, kills, random }) {
  const planned = Array.from({ length: commands }, (_, i) => ({
    name: `planned-${i}`,
    weight: oneOf(random, [1, 1, 1, 2, 2, 3, units, "all"]),
    ms: between(random, 100, 900),
    asksAt: between(random, 0, ASK_MS),
  }));
  for (let kill = 0; kill < Math.min(kills, commands); kill += 1)
    planned[kill].killedAfter = between(random, 200, 15_000);
  return planned;
}

/** Starts one command through the pool. It resolves with what became of it. */
async function ask(ofs, dir, { name, weight, ms, asksAt = 0, killedAfter }) {
  await sleep(asksAt);
  const askedAt = Date.now();
  const words = [process.execPath, STEP, marksFile(dir), name, String(ms)];
  const { child, ended, out } = ofs.start(
    "exec",
    "--weight",
    String(weight),
    "--name",
    name,
    "--",
    ...words,
  );
  const kill =
    killedAfter === undefined
      ? undefined
      : setTimeout(() => child.kill("SIGKILL"), killedAfter);
  const code = await ended;
  clearTimeout(kill);
  return { name, weight, askedAt, code, out: out() };
}

/** Keeps `width` light commands in the pool until `over.now` is set. */
async function stream(ofs, dir, { width, over, random }) {
  const asked = [];
  let count = 0;
  const lane = async () => {
    while (!over.now) {
      count += 1;
      const ms = between(random, ...LIGHT_MS);
      const light = { name: `light-${count}`, weight: 1, ms };
      asked.push(await ask(ofs, dir, light));
    }
  };
  await Promise.all(Array.from({ length: width }, lane));
  return asked;
}

/** How long a command waited for its units, by the witness; undefined when it never began. */
const waitOf = ({ name, askedAt }, spans) => {
  const span = spans.find(({ what }) => what === name);
  return span === undefined ? undefined : span.from - askedAt;
};

await scenario("work-pool", SIZES, async ({ dir, size, random }) => {
  const units = size.OFS_STRESS_UNITS;
  const waitMs = limitOf("wait-seconds") * 1000;
  const ofs = await commandLine(makeHome(dir, { parallelRuns: 1 }), dir);
  const { WorkPool } = await built("runtime/work-pool.js");
  WorkPool.open(ofs.env, {
    settings: { units, size: "fixed", weights: "declared" },
  }).close();

  const planned = plan({
    commands: size.OFS_STRESS_COMMANDS,
    units,
    kills: size.OFS_STRESS_KILLS,
    random,
  });
  const over = { now: false };
  const width = units * LIGHT_PER_UNIT;
  const lights = stream(ofs, dir, { width, over, random });
  const late = sleep(ASK_MS + waitMs, "late", { ref: false });
  const all = Promise.all(planned.map((command) => ask(ofs, dir, command)));
  const outcome = await Promise.race([all, late]);
  over.now = true;

  const problems = [];
  if (outcome === "late") {
    const spans = spansOf(readMarks(dir));
    const waiting = planned.filter(
      ({ name, killedAfter }) =>
        killedAfter === undefined && !spans.some(({ what }) => what === name),
    );
    const weights = waiting.map(({ weight }) => weight).join(", ");
    return [
      `${waiting.length} of ${planned.length} commands still waited after ${waitMs / 1000} s while lighter ones went on, of the weights ${weights}`,
    ];
  }
  const asked = [...outcome, ...(await lights)];
  const spans = spansOf(readMarks(dir));
  const killed = new Set(
    planned.filter((c) => c.killedAfter !== undefined).map((c) => c.name),
  );
  const waits = [];
  for (const command of asked) {
    const { name, weight, code, out } = command;
    if (code === "SIGKILL" && killed.has(name)) continue;
    if (code !== 0) problems.push(`${name} ended with ${code}: ${out}`);
    const waited = waitOf(command, spans);
    if (waited === undefined) problems.push(`${name} never ran`);
    else waits.push({ name, weight, waited });
  }
  const longest = waits.toSorted((a, b) => b.waited - a.waited)[0];
  if (longest.waited > waitMs)
    problems.push(
      `${longest.name} of weight ${longest.weight} waited ${(longest.waited / 1000).toFixed(0)} s, over the limit of ${waitMs / 1000} s`,
    );
  const { most, at } = mostAtOnce(spans, (span) => span.units);
  if (most > units)
    problems.push(
      `commands held ${most} units at once, over the pool's ${units} (at ${new Date(at).toISOString()})`,
    );
  const left = await leftAfter(dir, END_MS);
  problems.push(
    ...left.map((found) => `a process is left: ${processText(found)}`),
  );
  const pool = JSON.parse(await ofs.must("pool", "--json"));
  if (pool.holders.length + pool.waiters.length > 0)
    problems.push(
      `the pool still counts ${pool.holders.length} holders and ${pool.waiters.length} waiters, and every command has ended`,
    );
  say(
    `  ${planned.length} commands and ${asked.length - planned.length} light ones beside them; at most ${most} of ${units} units held; the longest wait was ${(longest.waited / 1000).toFixed(0)} s, of weight ${longest.weight}, limit ${waitMs / 1000} s`,
  );
  return problems;
});
