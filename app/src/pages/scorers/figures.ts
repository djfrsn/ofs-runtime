/** What the Scorers page works out of what it read: nothing the server's numbers do not hold. */
import type { ChartData } from "../../kit/chart-data.ts";
import type { ScorerData, WeekData } from "./reads.ts";

/** A share as a whole number of percent. */
export const percentOf = (share: number) => Math.round(share * 100);

/** How many weeks each side of a trend has. */
export const TREND_WEEKS = 4;

const rateOf = (weeks: readonly WeekData[]): number | undefined => {
  const verdicts = weeks.reduce((sum, week) => sum + week.verdicts, 0);
  const passed = weeks.reduce((sum, week) => sum + week.passed, 0);
  return verdicts === 0 ? undefined : passed / verdicts;
};

/**
 * How far the pass rate of the last four weeks is from that of the four before, in points of a
 * percent. Undefined when either has no verdict, or the server gives no weeks.
 */
export function trendOf({ weekly }: ScorerData): number | undefined {
  if (weekly === undefined || weekly.length < 2 * TREND_WEEKS) return undefined;
  const now = rateOf(weekly.slice(-TREND_WEEKS));
  const before = rateOf(weekly.slice(-2 * TREND_WEEKS, -TREND_WEEKS));
  if (now === undefined || before === undefined) return undefined;
  return Math.round((now - before) * 1000) / 10;
}

export interface Totals {
  readonly verdicts: number;
  /** Null when no scorer has a verdict. */
  readonly passRate: number | null;
  readonly validated: number;
  /** The scorer with the lowest pass rate, of those with a verdict. */
  readonly lowest: ScorerData | undefined;
  /** How many scorers rose, of how many have a trend. */
  readonly improving: number;
  readonly withTrend: number;
}

export function totalsOf(scorers: readonly ScorerData[]): Totals {
  const verdicts = scorers.reduce((sum, scorer) => sum + scorer.verdicts, 0);
  const passed = scorers.reduce((sum, scorer) => sum + scorer.passed, 0);
  const rated = scorers.filter((scorer) => scorer.passRate !== null);
  const trends = scorers.flatMap((scorer) => trendOf(scorer) ?? []);
  return {
    verdicts,
    passRate: verdicts === 0 ? null : passed / verdicts,
    validated: scorers.filter((scorer) => scorer.validated).length,
    lowest: rated.toSorted((a, b) => (a.passRate ?? 0) - (b.passRate ?? 0))[0],
    improving: trends.filter((trend) => trend > 0).length,
    withTrend: trends.length,
  };
}

const DAY = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
});

/** `Dec 1`, where the reader is; a text that is no time, as it was given. */
export function weekName(from: string): string {
  const time = new Date(from);
  return Number.isNaN(time.getTime()) ? from : DAY.format(time);
}

/** The pass rate of a scorer week by week, in percent; a week without a verdict is a gap. */
export const ratesOf = (weekly: readonly WeekData[]) =>
  weekly.map(({ passRate }) =>
    passRate === null ? null : percentOf(passRate),
  );

/** The pass rate of each scorer by week, as a chart of lines. The weeks are those of the first. */
export function weeklyChart(scorers: readonly ScorerData[]): ChartData {
  const withWeeks = scorers.filter(
    (scorer) => scorer.weekly?.some((week) => week.verdicts > 0) === true,
  );
  const weeks = withWeeks[0]?.weekly ?? [];
  return {
    kind: "line",
    categories: weeks.map(({ from }) => weekName(from)),
    series: withWeeks.map(({ slug, weekly = [] }) => ({
      label: slug,
      values: ratesOf(weekly),
    })),
  };
}

/** What a scorer scores, in words: `worker implementer`, `stages plan, review`, `the whole task`. */
export function targetWords(target: {
  readonly kind: "workers" | "stages" | "task";
  readonly names: readonly string[];
}): string {
  if (target.kind === "task") return "the whole task";
  const one = target.kind === "workers" ? "worker" : "stage";
  const what = target.names.length === 1 ? one : `${one}s`;
  return `${what} ${target.names.join(", ")}`;
}
