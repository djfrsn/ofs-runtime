/**
 * What the files of the model check share: the bounds of the gate and of the full run, those of
 * commands of known time, and the run of a list of cases (`work-model.test.ts`,
 * `work-model-turns.test.ts`, `work-model-first.test.ts`, `work-model-backfill.test.ts`,
 * `work-model-times.test.ts`).
 */
import type { Weight } from "../../src/exec/work.js";
import { hasTimes, hasUrgent, type Bounds } from "./work-model.js";
import { explore, type Failure } from "./work-model-check.js";
import { starvation, type Limit } from "./work-model-live.js";
/**
 * The gate runs the cases of three commands in pools of 1 to 3 units. With `OFS_MODEL_FULL` set
 * the pools go to 4 units and the cases of four commands run too: run it before a change to
 * the rule (docs/work-pool.md, "Checked").
 */
export const FULL = (process.env["OFS_MODEL_FULL"] ?? "") !== "";
export const SIZES = FULL ? [1, 2, 3, 4] : [1, 2, 3];

/**
 * The weights of the bounds for one size, each number of units once: in a pool whose size does
 * not change, `size`, `size + 1` and `all` are the same units, which the last case here shows.
 */
export const weightsFor = (size: number): Weight[] => [
  ...new Set<Weight>([0, 1, 2, size]),
];

/** Every choice of `count` weights where the order does not matter: requesters are alike. */
export function choices(weights: readonly Weight[], count: number): Weight[][] {
  if (count === 0) return [[]];
  return weights.flatMap((weight, at) =>
    choices(weights.slice(at), count - 1).map((rest) => [weight, ...rest]),
  );
}

export const alone = (weights: readonly Weight[]): Bounds["requesters"] =>
  weights.map((weight, r) => ({ weight, party: `task ${r}` }));

/** How long earlier runs took: of a short command, and of a long one whose runs differ. */
export const SHORT = [10, 10, 10];
export const LONG = [20, 50, 50, 50, 50];

/** A command with the times of its earlier runs, undefined when they are not known. */
export type Command = readonly [
  weight: Weight,
  walls: readonly number[] | undefined,
];

/** Bounds of commands of known time, each of its own task, that ask again for ever. */
export const known = (
  size: number,
  commands: readonly Command[],
  extra: Partial<Bounds> = {},
): Bounds => ({
  requesters: commands.map(([weight, walls], r) => ({
    weight,
    party: `task ${r}`,
    walls,
  })),
  sizes: [size],
  asks: Infinity,
  deaths: 0,
  silences: 0,
  resizes: 0,
  ...extra,
});

export interface Total {
  cases: number;
  states: number;
  steps: number;
  failures: Failure[];
}

/** The last limit a waiter gets past in these bounds. */
function lastLimit(bounds: Bounds): Limit {
  if (hasUrgent(bounds)) return "late";
  return hasTimes(bounds) ? "shut" : "aged";
}

/** Explores each case and adds up; with `live`, also looks for a waiter that waits for ever. */
export function run(cases: readonly Bounds[], live = false): Total {
  const total: Total = { cases: 0, states: 0, steps: 0, failures: [] };
  for (const bounds of cases) {
    const out = explore(bounds);
    total.cases += 1;
    total.states += out.states;
    total.steps += out.steps;
    total.failures.push(...out.failures);
    const starved = live ? starvation(out.nodes, lastLimit(bounds)) : undefined;
    if (starved !== undefined) total.failures.push(starved);
    if (total.failures.length > 0) break;
  }
  return total;
}

/**
 * The total of these cases and of their mirrors, in which two requesters of one weight have each
 * other's times. The pool knows a requester by its task and its arrival only, so a mirror has the
 * same states and steps under other names: each pair is explored once and counted twice.
 */
export const mirrored = (one: Total): Total => ({
  cases: 2 * one.cases,
  states: 2 * one.states,
  steps: 2 * one.steps,
  failures: one.failures,
});

export function sumOf(totals: readonly Total[]): Total {
  const sum: Total = { cases: 0, states: 0, steps: 0, failures: [] };
  for (const { cases, states, steps, failures } of totals) {
    sum.cases += cases;
    sum.states += states;
    sum.steps += steps;
    sum.failures.push(...failures);
  }
  return sum;
}

const started = Date.now();
export const note = (name: string, total: Total): void => {
  if (process.env["OFS_MODEL_COUNTS"] !== undefined)
    process.stderr.write(
      `${name}: ${total.cases} cases, ${total.states} states, ${total.steps} steps, at ${Date.now() - started} ms\n`,
    );
};
