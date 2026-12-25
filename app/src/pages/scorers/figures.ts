/**
 * What the Scorers page works out of what it read: nothing the server's numbers do not hold. The
 * numbers are of the weeks the server gives (twelve); from a server that gives none, of all time.
 */
import type { TrendSeries } from "../../kit/trend.tsx";
import { dayWords } from "../../kit/board-words.ts";
import type {
  ScorerData,
  ScorersData,
  VerdictData,
  WeekData,
} from "./reads.ts";
import { stageName } from "../../kit/stage-words.ts";

export interface Counted {
  readonly verdicts: number;
  readonly passed: number;
  /** Null when there is no verdict: that is not a rate of zero. */
  readonly passRate: number | null;
  /** The tasks the verdicts are of; undefined when the server does not count them. */
  readonly tasks: number | undefined;
  /** What the numbers are of: `12 weeks`, or `all time`. */
  readonly over: string;
}

const sum = (weeks: readonly WeekData[], of: "verdicts" | "passed") =>
  weeks.reduce((total, week) => total + week[of], 0);

/** The scorer's numbers over the weeks the server gives. */
export function countedOf(scorer: ScorerData): Counted {
  const { weekly } = scorer;
  if (weekly === undefined) {
    const { verdicts, passed, passRate } = scorer;
    return { verdicts, passed, passRate, tasks: undefined, over: "all time" };
  }
  const verdicts = sum(weekly, "verdicts");
  const passed = sum(weekly, "passed");
  return {
    verdicts,
    passed,
    passRate: verdicts === 0 ? null : passed / verdicts,
    tasks: weekly.every((week) => week.tasks !== undefined)
      ? weekly.reduce((total, week) => total + (week.tasks ?? 0), 0)
      : undefined,
    over: `${weekly.length} weeks`,
  };
}

/** `84 tasks scored in 12 weeks`; verdicts where the server does not count the tasks. */
export function scoredWords({ tasks, verdicts, over }: Counted): string {
  const [count, one, many] =
    tasks === undefined
      ? [verdicts, "verdict", "verdicts"]
      : [tasks, "task scored", "tasks scored"];
  const what = `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`;
  return over === "all time" ? `${what}, all time` : `${what} in ${over}`;
}

export interface Totals {
  /** Over every verdict of every scorer; null when there is none. */
  readonly passRate: number | null;
  readonly verdicts: number;
  /** The scorer with the lowest pass rate, of those with a verdict, and that rate. */
  readonly lowest:
    | { readonly scorer: ScorerData; readonly rate: number }
    | undefined;
  readonly validated: number;
  /** Not validated, with an agreement record: a person has begun to label. */
  readonly labelled: number;
  readonly scorers: number;
  /** What the numbers are of: `12 weeks`, or `all time` from a server that gives no weeks. */
  readonly over: string;
}

export function totalsOf({ scorers }: ScorersData): Totals {
  const counted = scorers.map((scorer) => ({ scorer, ...countedOf(scorer) }));
  const verdicts = counted.reduce((total, one) => total + one.verdicts, 0);
  const passed = counted.reduce((total, one) => total + one.passed, 0);
  const [lowest] = counted
    .flatMap(({ scorer, passRate }) =>
      passRate === null ? [] : [{ scorer, rate: passRate }],
    )
    .toSorted((a, b) => a.rate - b.rate);
  return {
    passRate: verdicts === 0 ? null : passed / verdicts,
    verdicts,
    lowest,
    validated: scorers.filter((scorer) => scorer.validated).length,
    labelled: scorers.filter(
      (scorer) => !scorer.validated && scorer.agreement !== undefined,
    ).length,
    scorers: scorers.length,
    over: counted.find(({ over }) => over !== "all time")?.over ?? "all time",
  };
}

/** The pass rate of a scorer week by week, in percent; a week without a verdict is a gap. */
export const ratesOf = (weekly: readonly WeekData[]) =>
  weekly.map(({ passRate }) =>
    passRate === null ? null : Math.round(passRate * 100),
  );

/** The weeks of a trend, named, and a line for each scorer over them. */
export interface WeeklyTrend {
  readonly times: readonly string[];
  readonly series: readonly TrendSeries[];
}

/**
 * The pass rate of each scorer by week, a line each, in the order of the scorers so that one has
 * the same colour here as on its card. The weeks are those of the first that has any. Every scorer
 * is a file of the factory, which the design calls custom: its line is dashed.
 */
export function weeklyTrend(scorers: readonly ScorerData[]): WeeklyTrend {
  const weeks = scorers.find(({ weekly }) => weekly !== undefined)?.weekly;
  return {
    times: (weeks ?? []).map(({ from }) => dayWords(from)),
    series: scorers.map(({ slug, weekly = [] }) => ({
      label: slug,
      values: ratesOf(weekly),
      dashed: true,
    })),
  };
}

type Target = NonNullable<ScorerData["config"]>["target"];

/** What a scorer scores, in words: `worker implementer`, `stages plan, review`, `the whole task`. */
export function targetWords(target: Target): string {
  if (target.kind === "task") return "the whole task";
  const one = target.kind === "workers" ? "worker" : "stage";
  const what = target.names.length === 1 ? one : `${one}s`;
  return `${what} ${target.names.join(", ")}`;
}

/**
 * `Samples 20%`, and of what: `Samples 20% of tasks at Implement and Review`. `name` is how a stage
 * is said: by its name, or by its identifier for the title.
 */
export function samplingWords(
  config: NonNullable<ScorerData["config"]>,
  long = false,
  name: (stage: string) => string = stageName,
): string {
  const share = `Samples ${config.samplingRate}%`;
  if (!long) return share;
  const { kind, names } = config.target;
  if (kind === "task") return `${share} of tasks, each as a whole`;
  const said = kind === "stages" ? names.map((one) => name(one)) : names;
  const at = new Intl.ListFormat("en-US").format(said);
  return `${share} of tasks ${kind === "stages" ? "at" : "by"} ${at}`;
}

/** `Unvalidated · 14 of 20 labelled`, as far as its record says. */
export function unvalidatedWords({ agreement }: ScorerData): string {
  if (agreement === undefined) return "Unvalidated";
  const needs = agreement.minSamples;
  return needs === null
    ? `Unvalidated · ${agreement.n} labelled`
    : `Unvalidated · ${agreement.n} of ${needs} labelled`;
}

/** The line under a scored task's title: the worker or the stage the verdict is of, else the task's id. */
export function underOf({ target, taskId }: VerdictData) {
  const [kind, ...name] = target.split(" ");
  if (name.length === 0 || (kind !== "worker" && kind !== "stage"))
    return { text: taskId, mono: true };
  const known = name.join(" ");
  return kind === "worker"
    ? { label: "Worker:", text: known, mono: true }
    : { label: "Stage:", text: stageName(known), known, mono: true };
}
