/**
 * The rule by which a suite, or one of its files, is asked to be made faster: the median of the
 * last ten runs of main, since a single run says as much of its runner as of the tests
 * (docs/quality.md, "Time is pinned"). Everything here is a pure function.
 */
import { type FileSpan, measure } from "./time-budget.ts";

/** How many runs an issue takes. */
export const RUNS_NEEDED = 10;

/** A run of main that measured a suite. */
export interface MainRun {
  readonly url: string;
  /** When the run was created, which is when its commit landed, as the forge writes a time. */
  readonly started: string;
  readonly spans: readonly FileSpan[];
}

/** What one run took for the subject: the whole suite, or one file. */
export interface RunTime {
  readonly url: string;
  readonly started: string;
  readonly seconds: number;
}

export interface Spread {
  readonly median: number;
  readonly lowest: number;
  readonly highest: number;
  readonly runs: readonly RunTime[];
}

export interface Verdict {
  /** How many runs count: never more than are needed. */
  readonly count: number;
  /** What the runs that count took; absent when none does. */
  readonly spread?: Spread;
  /** Whether enough runs count and their median is over the limit. */
  readonly over: boolean;
}

function spreadOf(runs: readonly RunTime[]): Spread | undefined {
  const sorted = runs.map(({ seconds }) => seconds).toSorted((a, b) => a - b);
  const lowest = sorted[0];
  const highest = sorted.at(-1);
  // The two in the middle, which are the same one when the number of runs is odd.
  const below = sorted[Math.floor((sorted.length - 1) / 2)];
  const above = sorted[Math.floor(sorted.length / 2)];
  if (
    lowest === undefined ||
    highest === undefined ||
    below === undefined ||
    above === undefined
  ) {
    return undefined;
  }
  return { median: (below + above) / 2, lowest, highest, runs };
}

/** What each run took for all its files together. */
export function suiteTimes(runs: readonly MainRun[]): RunTime[] {
  return runs.map(({ url, started, spans }) => ({
    url,
    started,
    seconds: measure(spans).totalSeconds,
  }));
}

/** What the file took in each run that has it. Of a file that two projects ran, the slower run. */
export function fileTimes(name: string, runs: readonly MainRun[]): RunTime[] {
  return runs.flatMap(({ url, started, spans }) => {
    const own = spans.filter((span) => span.name === name);
    return own.length === 0
      ? []
      : [{ url, started, seconds: measure(own).fileSeconds }];
  });
}

/**
 * Holds the first ten of `times` that count against the limit. `closed` says when the issues of
 * the same subject were closed: a run that is not younger than the last of them does not count,
 * so that a fix is not judged by the runs before it.
 */
export function judge(
  times: readonly RunTime[],
  closed: readonly string[],
  limit: number,
): Verdict {
  const last = Math.max(...closed.map((time) => Date.parse(time)));
  const counted = times
    .filter(({ started }) => Date.parse(started) > last)
    .slice(0, RUNS_NEEDED);
  const spread = spreadOf(counted);
  if (spread === undefined) return { count: 0, over: false };
  const over = counted.length === RUNS_NEEDED && spread.median > limit;
  return { count: counted.length, spread, over };
}

/** The median with the lowest and the highest, for a line of text. */
export function spreadText({ median, lowest, highest, runs }: Spread): string {
  return `${median.toFixed(1)} s, the median of ${runs.length} runs of main (lowest ${lowest.toFixed(1)} s, highest ${highest.toFixed(1)} s)`;
}
