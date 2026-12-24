/**
 * The model check of the work pool, second file: the ways to ask for the whole pool, commands that
 * ask for ever, random walks past the bounds, and weights nobody can read (docs/work-pool.md,
 * "Checked"). Apart from `work-model.test.ts` so that neither file is the long one of a runner.
 */
import { describe, expect, it } from "vitest";
import type { Weight } from "../../src/exec/work.js";
import { unitsOf } from "../../src/runtime/work-rule.js";
import {
  looked,
  startOf,
  stepsOf,
  type Bounds,
  type State,
} from "./work-model.js";
import { explore, stateFailures, stepFailures } from "./work-model-check.js";
import { starvation } from "./work-model-live.js";
import {
  FULL,
  SIZES,
  alone,
  choices,
  note,
  run,
  weightsFor,
} from "./work-model-kit.js";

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

/** Commands of urgent tasks beside commands of ordinary ones, all asking for ever. */
const urgent = (
  size: number,
  first: readonly Weight[],
  others: readonly Weight[],
): Bounds => ({
  requesters: [
    ...first.map((weight, r) => ({
      weight,
      party: `urgent ${r}`,
      urgent: true,
    })),
    ...others.map((weight, r) => ({ weight, party: `task ${r}` })),
  ],
  sizes: [size],
  asks: Infinity,
  deaths: FULL ? 1 : 0,
  silences: 0,
  resizes: 0,
});

describe("the work pool, a task that goes first", () => {
  it("grants its commands first, the others as before once it asks for nothing, and starves nobody", () => {
    const cases = (FULL ? SIZES : [2]).flatMap((size) => {
      const weights = [...new Set<Weight>([1, size])];
      return choices(weights, 2).flatMap((pair) =>
        weights.flatMap((one) => [
          urgent(size, [one], pair),
          urgent(size, pair, [one]),
        ]),
      );
    });
    const total = run(cases, true);
    note("urgent", total);
    expect(total.failures).toEqual([]);
    expect(total.states).toBe(FULL ? 440_954 : 34_019);
  });

  it("finds the waiter it passes for ever when the bound on it is taken out", () => {
    // Two urgent tasks that take turns in a pool of one unit.
    const out = explore({ ...urgent(1, [1, 1], [1]), neverLate: true });
    expect(starvation(out.nodes, "late")).toMatchObject({
      property: "no starvation",
      detail: expect.stringContaining("r2 waits for ever"),
    });
  });

  it("finds the ordinary command that passes an urgent one when the rule is told of none", () => {
    const bounds = urgent(2, [2], [1, 1]);
    const untold = {
      ...bounds,
      requesters: bounds.requesters.map((q) => ({ ...q, urgent: false })),
    };
    // r1 holds one unit of the two, r0 waits for both, and r2 would fit beside r1.
    let state = startOf(bounds);
    for (const label of [
      "r1 asks",
      "r1 looks: granted 1",
      "r0 asks",
      "r2 asks",
    ]) {
      const step = stepsOf(state, bounds).find((s) => s.label === label);
      expect(step, label).toBeDefined();
      state = step?.to ?? state;
    }
    expect(looked(state, bounds, 2).kind).toBe("look");
    const passed = looked(state, untold, 2);
    expect(passed.kind).toBe("grant");
    expect(stepFailures(state, passed, bounds)).toContainEqual([
      "urgent first",
      "r2 went before r0",
    ]);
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
          // Two of three have earlier runs, of times that differ.
          walls: r % 3 === 0 ? undefined : [r, 3 * r, 8 * r],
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
