/**
 * The learned size of the work pool (D-work-pool-11): a hill climb a person can follow. Pure;
 * `work-pool.ts` keeps the state and feeds it the measured runs.
 *
 * A sample is one run that ran while the pool was nearly full: the best wall time its command
 * ever had, over the wall time of this run (1: as fast as alone; 0.5: twice as slow). The score
 * of a size is the size times the mean sample: units, times how much of each is real progress.
 */

/** What one size measured. */
interface Measured {
  size: number;
  /** Mean of best wall time over wall time, 0 to 1. */
  progress: number;
  samples: number;
}

export interface SizeState {
  /** The size in force: `best`, or the size on trial. */
  size: number;
  /** The best size found so far. */
  best: number;
  /** `base`: measuring `best`. `up`, `down`: a trial. `rest`: holding `best` for a while. */
  phase: "base" | "up" | "down" | "rest";
  /** What `best` measured, once it has. */
  bestMeasured?: Measured;
  /** The last trial that lost or won, for the sentence `ofs pool` prints. */
  compared?: Measured;
  /** Runs with an id above this count toward the phase. */
  sinceRun: number;
}

export interface SizeBounds {
  min: number;
  max: number;
}

/** The runs since a phase began, as the learner is shown them. */
export interface SeenRuns {
  /** Of the runs at the size in force with the pool nearly full: best wall time over theirs. */
  samples: readonly number[];
  /** How many runs there were of any kind. */
  runs: number;
  /** The newest run's number. */
  lastRun: number;
}

/** Runs at a full pool a size is judged on. */
export const TRIAL_SAMPLES = 12;
/** Runs the best size is held for after a climb found nothing better. */
export const REST_RUNS = 60;
/** A size must score this much better to replace the best one. */
const BETTER = 1.03;

/** The bounds of a machine with `cores` cores: a quarter of them to twice as many. */
export function sizeBounds(cores: number): SizeBounds {
  return {
    min: Math.max(1, Math.floor(cores / 4)),
    max: Math.max(2, cores * 2),
  };
}

export function startSize(size: number, sinceRun: number): SizeState {
  return { size, best: size, phase: "base", sinceRun };
}

const stepOf = (size: number): number => Math.max(1, Math.round(size / 10));
const score = (m: Measured): number => m.size * m.progress;
const clamp = (n: number, b: SizeBounds): number =>
  Math.min(b.max, Math.max(b.min, n));

/** The next trial from `best` in a direction, or a rest when the bound is reached. */
function tryFrom(
  state: SizeState,
  direction: "up" | "down",
  bounds: SizeBounds,
  lastRun: number,
): SizeState {
  const step = stepOf(state.best);
  const size = clamp(
    direction === "up" ? state.best + step : state.best - step,
    bounds,
  );
  if (size !== state.best)
    return { ...state, size, phase: direction, sinceRun: lastRun };
  return direction === "up"
    ? tryFrom(state, "down", bounds, lastRun)
    : { ...state, size: state.best, phase: "rest", sinceRun: lastRun };
}

/**
 * The state after the runs since `state.sinceRun`. `samples` are those of them that ran at the
 * size in force with the pool nearly full; `runs` is how many there were of any kind; `lastRun`
 * is the newest run's id.
 */
export function nextSize(
  state: SizeState,
  seen: SeenRuns,
  bounds: SizeBounds,
): SizeState {
  const { samples, runs, lastRun } = seen;
  // Counted by the runs' numbers as well: only the last runs of a command are kept, so on a
  // machine that runs one command over and over fewer than a rest's worth are ever there.
  if (state.phase === "rest")
    return Math.max(runs, lastRun - state.sinceRun) < REST_RUNS
      ? state
      : { ...state, phase: "base", sinceRun: lastRun };
  if (samples.length < TRIAL_SAMPLES) return state;
  const measured: Measured = {
    size: state.size,
    progress: samples.reduce((a, b) => a + b, 0) / samples.length,
    samples: samples.length,
  };
  if (state.phase === "base")
    return tryFrom({ ...state, bestMeasured: measured }, "up", bounds, lastRun);
  const best = state.bestMeasured;
  if (best !== undefined && score(measured) > score(best) * BETTER) {
    // The trial won: it is the best size, and the climb goes on the same way.
    const won: SizeState = {
      ...state,
      best: measured.size,
      bestMeasured: measured,
      compared: best,
    };
    return tryFrom(won, state.phase, bounds, lastRun);
  }
  const lost: SizeState = { ...state, compared: measured };
  return state.phase === "up"
    ? tryFrom(lost, "down", bounds, lastRun)
    : { ...lost, size: state.best, phase: "rest", sinceRun: lastRun };
}

/** Why the size is what it is, in one sentence. */
export function sizeReason(state: SizeState): string {
  const { bestMeasured: best, compared } = state;
  const trial =
    state.phase === "up" || state.phase === "down"
      ? `; trying ${state.size}`
      : "";
  if (best === undefined || compared === undefined)
    return `size ${state.best}: not compared with another size yet${trial}`;
  if (compared.progress <= 0 || best.progress <= 0)
    return `size ${state.best}${trial}`;
  const longer = Math.round((best.progress / compared.progress - 1) * 100);
  const how =
    longer >= 0
      ? `took ${longer}% longer`
      : `were ${-longer}% faster, which did not make up for the units`;
  return `size ${state.best}: at ${compared.size} the same commands ${how}${trial}`;
}
