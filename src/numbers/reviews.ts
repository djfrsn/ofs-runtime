/**
 * How well, how fast and at what cost a factory's reviews work, over a time range: for all of
 * them, for each reviewer model and for each risk tier. Pure functions of what `review-facts.ts`
 * folded; `REVIEW_DEFINITIONS` says what each number means, and `ofs reviews` and
 * `GET /api/factory/<id>/reviews` answer the same object.
 *
 * Each number is placed in the range by the time of what it counts: a review by its verdict, the
 * time between two reviews by the start of the second, a return by the moment the task went back,
 * and what is told per task by the time the task finished.
 */
import { addTurnCost, emptyCost, mergeCost, type CostSum } from "./cost.js";
import { inRange, type TimeRange } from "./range.js";
import { NOT_RECORDED } from "./report.js";
import { REVIEW_DEFINITIONS } from "./review-definitions.js";
import {
  reviewerOf,
  type ReviewFinding,
  type TaskReview,
  type TaskReviews,
} from "./review-facts.js";
import { median, percentile } from "./stats.js";
import { terminalAt } from "./task-numbers.js";

/** How often something happened, and the tasks it happened in, sorted. */
export interface TaskCount {
  count: number;
  tasks: string[];
}

/** Some values and the tasks they are of; null, never zero, where there is no value. */
export interface Spread extends TaskCount {
  mean: number | null;
  median: number | null;
  /** The 90th percentile by nearest rank. */
  slowestTenth: number | null;
}

/** What some reviews, or the reviews of some tasks, cost. */
export interface ReviewCost {
  sum: CostSum;
  /** In dollars, of those that reported a cost. */
  reported: Spread;
  /** In dollars, of those with turns the runtime estimated; never added to `reported`. */
  estimated: Spread;
}

/** The findings something is known to be true of. */
interface KnownCount {
  /** Null, never zero, when it is known of none and the log does not say it of some. */
  count: number | null;
  tasks: string[];
  /** The findings of which the log does not say it. */
  notRecorded: TaskCount;
}

export interface FindingCount extends TaskCount {
  name: string;
  blocked: KnownCount;
}

/** The numbers of one set of reviews. Every time is in milliseconds. */
export interface ReviewNumbers {
  reviews: TaskCount;
  roundsPerTask: Spread;
  approvedFirst: TaskCount;
  time: {
    first: Spread;
    later: Spread;
    /** All reviews of a finished task together. */
    perTask: Spread;
    /** `perTask` as a share of the task's time, 0 to 1. */
    shareOfTask: Spread;
    /** From a review that asked for changes to the next one. */
    toNextReview: Spread;
  };
  cost: { first: ReviewCost; later: ReviewCost; perTask: ReviewCost };
  sentBackByReviewer: TaskCount;
  sentBackAfterApproval: TaskCount & { byGate: TaskCount; byOther: TaskCount };
  findings: {
    bySeverity: FindingCount[];
    byCategory: FindingCount[];
    foundLate: KnownCount;
  };
}

export interface ReviewsReport {
  factory: { id: string; name: string };
  /** The start of the range; null for the whole log. */
  since: string | null;
  total: ReviewNumbers;
  /** By the reviewer that ran them, most reviews first. */
  models: (ReviewNumbers & { adapter: string; model: string })[];
  /** By the risk tier of the review: low, medium, high, then any other. */
  tiers: (ReviewNumbers & { tier: string })[];
  definitions: Record<string, string>;
}

/** A value with the task it is of. */
interface Of<T> {
  task: string;
  value: T;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

const countOf = (items: readonly Of<unknown>[]): TaskCount => ({
  count: items.length,
  tasks: [...new Set(items.map(({ task }) => task))].toSorted(),
});

function spreadOf(items: readonly Of<number>[]): Spread {
  const values = items.map(({ value }) => value);
  const sum = values.reduce((a, b) => a + b, 0);
  const middle = median(values);
  return {
    ...countOf(items),
    mean: values.length === 0 ? null : round(sum / values.length),
    median: middle === null ? null : round(middle),
    slowestTenth: percentile(values, 0.9),
  };
}

/** The items that have a value. */
const known = <T>(items: readonly Of<T | null | undefined>[]): Of<T>[] =>
  items.flatMap(({ task, value }) =>
    value === null || value === undefined ? [] : [{ task, value }],
  );

function costOfReviews(reviews: readonly TaskReview[]): CostSum {
  const sum = emptyCost();
  for (const { usage } of reviews.flatMap(({ turns }) => turns))
    addTurnCost(sum, usage);
  return sum;
}

/** The cost of each entry of `items`, one or more reviews. */
function reviewCost(items: readonly Of<readonly TaskReview[]>[]): ReviewCost {
  const costs = items.map(({ task, value }) => ({
    task,
    value: costOfReviews(value),
  }));
  const each = (pick: (cost: CostSum) => number | null) =>
    spreadOf(
      known(costs.map(({ task, value }) => ({ task, value: pick(value) }))),
    );
  return {
    sum: costs.reduce((sum, { value }) => mergeCost(sum, value), emptyCost()),
    reported: each(({ usd }) => usd),
    estimated: each(({ estimatedUsd }) => estimatedUsd),
  };
}

const timeOf = ({ startedAt, endedAt }: TaskReview): number | undefined =>
  endedAt === undefined ? undefined : Math.max(0, endedAt - startedAt);

/** The time of several reviews together; undefined when that of one is not known. */
function timeTogether(reviews: readonly TaskReview[]): number | undefined {
  let sum = 0;
  for (const review of reviews) {
    const ms = timeOf(review);
    if (ms === undefined) return undefined;
    sum += ms;
  }
  return sum;
}

const RANKS = {
  severity: ["high", "medium", "low"],
  tier: ["low", "medium", "high"],
};

/** In the order of `ranks`, then by name. */
const byRank = (ranks: readonly string[]) => (a: string, b: string) => {
  const rank = (name: string) =>
    ranks.includes(name) ? ranks.indexOf(name) : ranks.length;
  return rank(a) - rank(b) || a.localeCompare(b);
};

/** Of how many findings `says` is true; it is undefined where the log does not say. */
function knownCount(
  findings: readonly Of<ReviewFinding>[],
  says: (finding: ReviewFinding) => boolean | undefined,
): KnownCount {
  const { count, tasks } = countOf(findings.filter((one) => says(one.value)));
  const notRecorded = countOf(
    findings.filter((one) => says(one.value) === undefined),
  );
  return {
    count: count === 0 && notRecorded.count > 0 ? null : count,
    tasks,
    notRecorded,
  };
}

function findingCounts(
  findings: readonly Of<ReviewFinding>[],
  nameOf: (finding: ReviewFinding) => string,
): FindingCount[] {
  const names = new Set(findings.map(({ value }) => nameOf(value)));
  return [...names].map((name) => {
    const mine = findings.filter(({ value }) => nameOf(value) === name);
    return {
      name,
      ...countOf(mine),
      blocked: knownCount(mine, ({ blocked }) => blocked),
    };
  });
}

function findingNumbers(
  reviews: readonly Of<TaskReview>[],
): ReviewNumbers["findings"] {
  const findings = reviews.flatMap(({ task, value }) =>
    value.findings.map((finding) => ({ task, value: finding })),
  );
  const severity = byRank(RANKS.severity);
  return {
    bySeverity: findingCounts(
      findings,
      (one) => one.severity ?? NOT_RECORDED,
    ).toSorted((a, b) => severity(a.name, b.name)),
    byCategory: findingCounts(findings, (one) => one.category).toSorted(
      (a, b) => b.count - a.count || a.name.localeCompare(b.name),
    ),
    foundLate: knownCount(findings, ({ late }) => late),
  };
}

/** The reviewed tasks that finished in the range, each with those of its reviews that `pick` takes. */
function finishedTasks(
  tasks: readonly TaskReviews[],
  range: TimeRange,
  pick: Which,
): (Of<TaskReview[]> & { taskMs: number | undefined })[] {
  return tasks.flatMap(({ taskId, facts, reviews }) => {
    const end = terminalAt(facts);
    const mine = reviews.filter(pick);
    if (end === undefined || !inRange(end, range) || mine.length === 0)
      return [];
    const created = Date.parse(facts.createdAt ?? "");
    const taskMs = end > created ? end - created : undefined;
    return [{ task: taskId, value: mine, taskMs }];
  });
}

/** Which reviews a set of numbers is of. */
type Which = (review: TaskReview) => boolean;

/** What of the tasks' events falls in the range, for the reviews `pick` takes. */
function happened(
  tasks: readonly TaskReviews[],
  range: TimeRange,
  pick: Which,
) {
  const within = <T extends { at: number; review: TaskReview }>(
    list: (task: TaskReviews) => readonly T[],
  ): Of<T>[] =>
    tasks.flatMap((task) =>
      list(task)
        .filter(({ at, review }) => inRange(at, range) && pick(review))
        .map((value) => ({ task: task.taskId, value })),
    );
  const reviews = tasks.flatMap(({ taskId, reviews: made }) =>
    made
      .filter(
        (one) =>
          one.verdict !== undefined &&
          inRange(one.verdict.at, range) &&
          pick(one),
      )
      .map((value) => ({ task: taskId, value })),
  );
  return {
    reviews,
    waits: within(({ waits }) => waits),
    returns: within(({ returns }) => returns),
    finished: finishedTasks(tasks, range, pick),
  };
}

type Happened = ReturnType<typeof happened>;

const nothing = (h: Happened) =>
  h.reviews.length + h.waits.length + h.returns.length + h.finished.length ===
  0;

function numbersOf(h: Happened): ReviewNumbers {
  const { reviews, waits, returns, finished } = h;
  const first = reviews.filter(({ value }) => value.round === 1);
  const later = reviews.filter(({ value }) => value.round > 1);
  const rounds = countOf(reviews).tasks.map((task) => ({
    task,
    value: reviews.filter((one) => one.task === task).length,
  }));
  const times = (of: readonly Of<TaskReview>[]) =>
    spreadOf(
      known(of.map(({ task, value }) => ({ task, value: timeOf(value) }))),
    );
  const costs = (of: readonly Of<TaskReview>[]) =>
    reviewCost(of.map(({ task, value }) => ({ task, value: [value] })));
  const together = finished.map(({ task, value, taskMs }) => {
    const ms = timeTogether(value);
    const share =
      ms === undefined || taskMs === undefined ? undefined : ms / taskMs;
    return { task, ms, share };
  });
  const back = (approved: boolean) =>
    returns.filter(({ value }) => value.review.verdict?.approved === approved);
  const afterApproval = back(true);
  return {
    reviews: countOf(reviews),
    roundsPerTask: spreadOf(rounds),
    approvedFirst: countOf(
      first.filter(({ value }) => value.verdict?.approved),
    ),
    time: {
      first: times(first),
      later: times(later),
      perTask: spreadOf(
        known(together.map(({ task, ms }) => ({ task, value: ms }))),
      ),
      shareOfTask: spreadOf(
        known(together.map(({ task, share }) => ({ task, value: share }))),
      ),
      toNextReview: spreadOf(
        waits.map(({ task, value }) => ({ task, value: value.ms })),
      ),
    },
    cost: {
      first: costs(first),
      later: costs(later),
      perTask: reviewCost(finished),
    },
    sentBackByReviewer: countOf(back(false)),
    sentBackAfterApproval: {
      ...countOf(afterApproval),
      byGate: countOf(afterApproval.filter(({ value }) => value.byGate)),
      byOther: countOf(afterApproval.filter(({ value }) => !value.byGate)),
    },
    findings: findingNumbers(reviews),
  };
}

const whoRan = (review: TaskReview) => {
  const { adapter = NOT_RECORDED, model = NOT_RECORDED } = reviewerOf(review);
  return { adapter, model };
};

const tierOf = ({ tier = NOT_RECORDED }: TaskReview) => tier;

export interface ReviewsRequest {
  factory: { id: string; name: string };
  /** The start of the range, in ms; absent for the whole log. */
  since?: number | undefined;
  now: number;
}

/** The numbers of a factory's reviews from `since` to `now`. */
export function reviewsReport(
  tasks: readonly TaskReviews[],
  { factory, since, now }: ReviewsRequest,
): ReviewsReport {
  const range = { from: since ?? 0, to: now + 1 };
  const all = tasks.flatMap(({ reviews }) => reviews);
  const models = new Map(
    all.map(whoRan).map((who) => [JSON.stringify(who), who]),
  );
  const tiers = [...new Set(all.map(tierOf))].toSorted(byRank(RANKS.tier));
  /** The numbers of a group, or none when nothing of it is in the range. */
  const group = (pick: Which): ReviewNumbers[] => {
    const found = happened(tasks, range, pick);
    return nothing(found) ? [] : [numbersOf(found)];
  };
  return {
    factory: { id: factory.id, name: factory.name },
    since: since === undefined ? null : new Date(since).toISOString(),
    total: numbersOf(happened(tasks, range, () => true)),
    models: [...models]
      .flatMap(([key, who]) =>
        group((review) => JSON.stringify(whoRan(review)) === key).map(
          (numbers) => ({ ...who, ...numbers }),
        ),
      )
      .toSorted(
        (a, b) =>
          b.reviews.count - a.reviews.count ||
          a.model.localeCompare(b.model) ||
          a.adapter.localeCompare(b.adapter),
      ),
    tiers: tiers.flatMap((tier) =>
      group((review) => tierOf(review) === tier).map((numbers) => ({
        tier,
        ...numbers,
      })),
    ),
    definitions: { ...REVIEW_DEFINITIONS },
  };
}

/** Whether the range holds nothing any of the numbers counts. */
export const isEmptyReport = ({ models }: ReviewsReport): boolean =>
  models.length === 0;
