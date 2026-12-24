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

import {
  FULL,
  SIZES,
  alone,
  choices,
  note,
  run,
  weightsFor,
} from "./work-model-kit.js";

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
