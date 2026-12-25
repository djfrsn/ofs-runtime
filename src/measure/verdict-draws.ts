/**
 * How sure a number of a benchmark run is: the run's tasks are drawn again, with replacement, as
 * many as there are, and the number is worked out for each draw. The trials of a task stay
 * together, because they are not independent of each other; every configuration has the same drawn
 * tasks, so a difference of two is over the same tasks. The seed is fixed: the same report gives
 * the same numbers.
 */
import type { LikelyRange } from "./verdict-types.js";

/**
 * With this many the share of draws under a number is known to a tenth of a percent, so an end is
 * the same for nearly every seed, and beside it, by what one trial counts, for the others.
 */
const DRAWS = 50_000;
const SEED = 20_251_225;
/** The part of the draws outside the range, at each end: 95% are between. */
const OUTSIDE = 0.025;

/** The minimal standard generator of Park and Miller: whole numbers that a double holds exactly. */
function* numbers(seed: number): Generator<number, never> {
  const modulus = 2_147_483_647;
  let state = seed;
  for (;;) {
    state = (state * 48_271) % modulus;
    // Under 1, so that it never names a task past the last.
    yield (state - 1) / modulus;
  }
}

export interface Draws {
  tasks: number;
  /** For each draw in turn, how often each of the tasks is in it. */
  times: Uint16Array;
}

export function drawTasks(tasks: number, seed = SEED): Draws {
  const random = numbers(seed);
  const times = new Uint16Array(DRAWS * tasks);
  for (let draw = 0; draw < times.length; draw += tasks)
    for (let i = 0; i < tasks; i += 1) {
      const task = draw + Math.floor(random.next().value * tasks);
      times[task] = (times[task] ?? 0) + 1;
    }
  return { tasks, times };
}

/** Sum and count of what one task of one configuration measured. */
export interface TaskSum {
  sum: number;
  of: number;
}

/** The mean over the drawn tasks, for each draw; NaN where a draw has nothing of it. */
export function meansOf(
  measured: readonly TaskSum[],
  { tasks, times }: Draws,
): number[] {
  const means: number[] = [];
  for (let draw = 0; draw < times.length; draw += tasks) {
    let sum = 0;
    let of = 0;
    for (const [i, task] of measured.entries()) {
      const drawn = times[draw + i] ?? 0;
      sum += drawn * task.sum;
      of += drawn * task.of;
    }
    means.push(sum / of);
  }
  return means;
}

/** Six decimals: two sums of the same numbers in another order are then the same number. */
export const tidy = (n: number): number => Math.round(n * 1e6) / 1e6 + 0;

/** Where 95% of the values are; a draw with nothing to measure is passed over. */
export function rangeOf(values: readonly number[]): LikelyRange {
  const sorted = Float64Array.from(
    values.filter((n) => !Number.isNaN(n)),
  ).toSorted();
  const at = (part: number): number => {
    const place = part * (sorted.length - 1);
    const below = sorted[Math.floor(place)] ?? 0;
    const above = sorted[Math.ceil(place)] ?? below;
    return tidy(below + (above - below) * (place - Math.floor(place)));
  };
  return { low: at(OUTSIDE), high: at(1 - OUTSIDE) };
}
