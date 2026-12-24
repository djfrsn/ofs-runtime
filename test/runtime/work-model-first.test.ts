/**
 * The model check of the work pool, whose turn it is: beside a task that keeps asking, and beside a
 * task that goes first (docs/work-pool.md, "Checked"). Apart from `work-model-turns.test.ts` so that
 * neither file is the long one of a runner.
 */
import { describe, expect, it } from "vitest";
import type { Weight } from "../../src/exec/work.js";
import { looked, startOf, stepsOf, type Bounds } from "./work-model.js";
import { explore, stepFailures } from "./work-model-check.js";
import { starvation } from "./work-model-live.js";
import { FULL, SIZES, choices, note, run } from "./work-model-kit.js";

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

describe("the work pool, a task that keeps asking", () => {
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
