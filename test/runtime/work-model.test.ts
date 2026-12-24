/**
 * The model check of the work pool (docs/work-pool.md, "Checked"). The explorer drives the
 * pool's own code (`work-core.ts`, `work-rule.ts`) through every order of events for a few
 * requesters and holds every reachable state to the pool's properties. Exhaustive for the bounds
 * named in each case; a random walk goes past them. Not a proof for every size.
 */
import { describe, expect, it } from "vitest";
import type { Weight } from "../../src/exec/work.js";
import { unitsOf } from "../../src/runtime/work-rule.js";
import { startOf, stepsOf, type Bounds, type State } from "./work-model.js";
import {
  explore,
  stateFailures,
  stepFailures,
  type Failure,
} from "./work-model-check.js";
import { starvation } from "./work-model-live.js";

/**
 * The gate runs the cases of three commands in pools of 1 to 3 units. With `OFS_MODEL_FULL` set
 * the pools go to 4 units and the cases of four commands run too: run it before a change to
 * the rule (docs/work-pool.md, "Checked").
 */
const FULL = (process.env["OFS_MODEL_FULL"] ?? "") !== "";
const SIZES = FULL ? [1, 2, 3, 4] : [1, 2, 3];

/**
 * The weights of the bounds for one size, each number of units once: in a pool whose size does
 * not change, `size`, `size + 1` and `all` are the same units, which the last case here shows.
 */
const weightsFor = (size: number): Weight[] => [
  ...new Set<Weight>([0, 1, 2, size]),
];

/** Every choice of `count` weights where the order does not matter: requesters are alike. */
function choices(weights: readonly Weight[], count: number): Weight[][] {
  if (count === 0) return [[]];
  return weights.flatMap((weight, at) =>
    choices(weights.slice(at), count - 1).map((rest) => [weight, ...rest]),
  );
}

const alone = (weights: readonly Weight[]): Bounds["requesters"] =>
  weights.map((weight, r) => ({ weight, party: `task ${r}` }));

interface Total {
  cases: number;
  states: number;
  steps: number;
  failures: Failure[];
}

/** Explores each case and adds up; with `live`, also looks for a waiter that waits for ever. */
function run(cases: readonly Bounds[], live = false): Total {
  const total: Total = { cases: 0, states: 0, steps: 0, failures: [] };
  for (const bounds of cases) {
    const out = explore(bounds);
    total.cases += 1;
    total.states += out.states;
    total.steps += out.steps;
    total.failures.push(...out.failures);
    const starved = live ? starvation(out.nodes) : undefined;
    if (starved !== undefined) total.failures.push(starved);
    if (total.failures.length > 0) break;
  }
  return total;
}

const started = Date.now();
const note = (name: string, total: Total): void => {
  if (process.env["OFS_MODEL_COUNTS"] !== undefined)
    process.stderr.write(
      `${name}: ${total.cases} cases, ${total.states} states, ${total.steps} steps, at ${Date.now() - started} ms\n`,
    );
};

describe("the work pool, every order of events", () => {
  it("holds its properties for three commands of every weight, one of which may die", () => {
    const cases = SIZES.flatMap((size) =>
      choices(weightsFor(size), 3).map((weights) => ({
        requesters: alone(weights),
        sizes: [size],
        asks: 1,
        deaths: 1,
        silences: 0,
        resizes: 0,
      })),
    );
    const total = run(cases);
    note("three commands", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(FULL ? 49_600 : 30_398);
  });

  it("holds them when a command dies and another goes silent and comes back", () => {
    const cases = (FULL ? SIZES : [1, 2]).flatMap((size) =>
      choices([...new Set<Weight>([1, size + 1])], 3).map((weights) => ({
        requesters: alone(weights),
        sizes: [size],
        asks: 1,
        deaths: 1,
        silences: 1,
        resizes: 0,
      })),
    );
    const total = run(cases);
    note("death and silence", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(FULL ? 108_240 : 49_368);
  });

  it.runIf(FULL)("holds them for four commands of every weight", () => {
    const cases = SIZES.flatMap((size) =>
      choices(weightsFor(size), 4).map((weights) => ({
        requesters: alone(weights),
        sizes: [size],
        asks: 1,
        deaths: 0,
        silences: 0,
        resizes: 0,
      })),
    );
    const total = run(cases);
    note("four commands", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(228_834);
  });

  it.runIf(FULL)("holds them for four commands, one of which may die", () => {
    const cases = SIZES.flatMap((size) =>
      [[0, 1, 2, size], ...(size === 3 ? [[1, 1, 2, size]] : [])].map(
        (weights) => ({
          requesters: alone(weights),
          sizes: [size],
          asks: 1,
          deaths: 1,
          silences: 0,
          resizes: 0,
        }),
      ),
    );
    const total = run(cases);
    note("four commands, a death", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(39_950);
  });

  it("holds them while the pool's size changes under the commands", () => {
    const once = SIZES.flatMap((size) =>
      choices([...new Set<Weight>([1, 2, size + 1])], 3).map((weights) => ({
        requesters: alone(weights),
        sizes: [size, ...SIZES.filter((other) => other !== size)],
        asks: 1,
        deaths: 0,
        silences: 0,
        resizes: 1,
      })),
    );
    const twice = SIZES.flatMap((size) =>
      choices([...new Set<Weight>([1, 2, size + 1, "all"])], 2).map(
        (weights) => ({
          requesters: alone(weights),
          sizes: [size, ...SIZES.filter((other) => other !== size)],
          asks: 1,
          deaths: 1,
          silences: 0,
          resizes: 2,
        }),
      ),
    );
    const total = run([...once, ...twice]);
    note("size changes", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(FULL ? 119_270 : 58_282);
  });

  it("holds them when two commands are one task's", () => {
    const cases = SIZES.flatMap((size) =>
      choices([...new Set<Weight>([1, 2, size])], 3).map((weights) => ({
        requesters: weights.map((weight, r) => ({
          weight,
          party: r < 2 ? "task a" : "task b",
        })),
        sizes: [size],
        asks: Infinity,
        deaths: 0,
        silences: 0,
        resizes: 0,
      })),
    );
    const total = run(cases, true);
    note("one task twice", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(FULL ? 15_458 : 9_216);
  });
});

describe("the three ways to ask for the whole pool", () => {
  it("are one: the size, more than the size, and `all` give the same states and steps", () => {
    for (const size of SIZES) {
      const counts = [size, size + 1, "all" as const].map((whole) => {
        const out = explore({
          requesters: alone([1, 2, whole]),
          sizes: [size],
          asks: 1,
          deaths: 1,
          silences: 0,
          resizes: 0,
        });
        expect(out.failures).toEqual([]);
        return [out.states, out.steps];
      });
      expect(new Set(counts.map(String)).size).toBe(1);
    }
  });
});

/**
 * A greedy task: two commands of task a, one of task b and one of no task, of weight 1, all of
 * which ask again and again.
 */
const greedy = (size: number, own: readonly Weight[], b: Weight): Bounds => ({
  requesters: [
    ...own.map((weight) => ({ weight, party: "task a" })),
    { weight: b, party: "task b" },
    { weight: 1, party: "shell", noTask: true },
  ],
  sizes: [size],
  asks: Infinity,
  deaths: 0,
  silences: 0,
  resizes: 0,
});

describe("the work pool, commands that ask for ever", () => {
  it("serves every waiter when holders release or die: no fair round leaves one waiting", () => {
    const three = SIZES.flatMap((size) =>
      choices(weightsFor(size), 3).map((weights) => ({
        requesters: alone(weights),
        sizes: [size],
        asks: Infinity,
        deaths: 1,
        silences: 0,
        resizes: 0,
      })),
    );
    const silent = (FULL ? SIZES : [2]).map((size) => ({
      requesters: alone([1, 2, size]),
      sizes: [size],
      asks: Infinity,
      deaths: 1,
      silences: 1,
      resizes: 0,
    }));
    const four = SIZES.map((size) => ({
      requesters: alone([1, 1, 2, size]),
      sizes: [size],
      asks: Infinity,
      deaths: 0,
      silences: 0,
      resizes: 0,
    }));
    const total = run([...three, ...silent, ...(FULL ? four : [])], true);
    note("for ever", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(FULL ? 534_292 : 143_323);
  });

  it("gives the others their turn beside a greedy task, and starves nobody", () => {
    const cases = (FULL ? SIZES : [2]).flatMap((size) => {
      const weights = [...new Set<Weight>([1, size])];
      return choices(weights, 2).flatMap((own) =>
        weights.map((b) => greedy(size, own, b)),
      );
    });
    const total = run(cases, true);
    note("a greedy task", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(FULL ? 219_517 : 64_206);
  });

  it("finds the greedy task that is granted twice in a row when the turns are taken out", () => {
    const out = explore({ ...greedy(1, [1, 1], 1), noTurns: true });
    expect(out.failures).toMatchObject([
      {
        property: "fair turns",
        detail: "r0 went while r2 waited, fitted, and had the earlier turn",
      },
    ]);
  });

  it("finds the heavy waiter that light ones pass for ever when the pass limit is taken out", () => {
    const out = explore({
      requesters: alone([2, 1, 1]),
      sizes: [2],
      asks: Infinity,
      deaths: 0,
      silences: 0,
      resizes: 0,
      neverAges: true,
    });
    expect(out.failures.map((failure) => failure.property)).toContain(
      "no passing",
    );
    expect(starvation(out.nodes)).toMatchObject({
      property: "no starvation",
      detail: expect.stringContaining("r0 waits for ever"),
    });
  });
});

/** A small generator of numbers that gives the same ones for the same seed (mulberry32). */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("the work pool, past the bounds", () => {
  it("holds its properties on random walks of twelve commands in pools of up to 32 units", () => {
    const failures: unknown[] = [];
    let steps = 0;
    for (let seed = 1; seed <= 6 && failures.length === 0; seed += 1) {
      const random = seeded(seed);
      const pick = <T>(from: readonly T[]): T | undefined =>
        from[Math.floor(random() * from.length)];
      const sizes = [8, 3, 16, 32, 1];
      const weights: Weight[] = [0, 1, 2, 3, 5, 8, 16, 33, "all"];
      const bounds: Bounds = {
        requesters: Array.from({ length: 12 }, (_, r) => ({
          weight: pick(weights) ?? 1,
          party: `task ${r % 5}`,
        })),
        sizes,
        asks: Infinity,
        deaths: 3,
        silences: 4,
        resizes: 6,
      };
      let state: State = startOf(bounds);
      const trace: string[] = [];
      for (let at = 0; at < 700 && failures.length === 0; at += 1) {
        const step = pick(stepsOf(state, bounds));
        if (step === undefined) break;
        trace.push(step.label);
        const found = [
          ...stepFailures(state, step, bounds),
          ...stateFailures(step.to, bounds),
        ];
        if (found.length > 0) failures.push({ seed, found, trace });
        state = step.to;
        steps += 1;
      }
    }
    expect(failures).toEqual([]);
    expect(steps).toBe(4200);
  });
});

describe("a weight nobody can read", () => {
  it("is still a number of units within the pool, so its command never waits for ever", () => {
    const odd = [Number.NaN, Infinity, -Infinity, -3, 0, 0.4, 2.7, 1e308];
    for (const size of [1, 2, 3, 4, 30])
      for (const weight of odd) {
        const units = unitsOf(weight, size);
        expect(Number.isInteger(units), `${weight} of ${size}`).toBe(true);
        expect(units).toBeGreaterThanOrEqual(1);
        expect(units).toBeLessThanOrEqual(size);
      }
  });
});
