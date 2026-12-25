/**
 * The reviews at high risk over a time range: how many ran on a role's `escalation`, how many had
 * none to run on, and which of the factory's rules made the tasks high. `ofs reviews` and the
 * Metrics page of the control room show the same object.
 */
import { inRange, type TimeRange } from "./range.js";
import type { TaskReview, TaskReviews } from "./review-facts.js";
import { countOf, type Of, type TaskCount } from "./task-count.js";

/** One rule of the factory's `x-ofs.risk.rules`; its `count` is a number of tasks. */
interface HighRule extends TaskCount {
  /** Its number in the factory's list, from 1, as it was when the review started. */
  rule: number;
  /** The conditions of it that changes met, as the factory states them, the most frequent first. */
  matched: string[];
}

export interface HighRisk {
  reviews: TaskCount;
  /** Those that ran on an `escalation`. */
  escalated: TaskCount;
  /** Those for which no entry of the role had an `escalation` to run on. */
  escalationMissing: TaskCount;
  /** Most tasks first. */
  rules: HighRule[];
  /** Tasks at high risk that no rule made so: each counts once, as for a rule. */
  noRule: TaskCount;
}

/** A count of tasks, each once. */
function tasksOf(items: readonly Of<unknown>[]): TaskCount {
  const { tasks } = countOf(items);
  return { count: tasks.length, tasks };
}

/** The conditions met, by how many tasks met each, then by name. */
function conditionsOf(met: readonly Of<string>[]): string[] {
  const names = [...new Set(met.map(({ value }) => value))];
  return names
    .map((name) => ({
      name,
      ...tasksOf(met.filter(({ value }) => value === name)),
    }))
    .toSorted((a, b) => b.count - a.count || a.name.localeCompare(b.name))
    .map(({ name }) => name);
}

function rulesOf(reviews: readonly Of<TaskReview>[]): HighRule[] {
  const matches = reviews.flatMap(({ task, value }) =>
    value.highRules.map((match) => ({ task, value: match })),
  );
  return [...new Set(matches.map(({ value }) => value.rule))]
    .map((rule) => {
      const mine = matches.filter(({ value }) => value.rule === rule);
      const met = mine.flatMap(({ task, value }) =>
        value.met.map((name) => ({ task, value: name })),
      );
      return { rule, matched: conditionsOf(met), ...tasksOf(mine) };
    })
    .toSorted((a, b) => b.count - a.count || a.rule - b.rule);
}

/** The reviews at high risk whose verdict is in the range. */
export function highRiskOf(
  tasks: readonly TaskReviews[],
  range: TimeRange,
): HighRisk {
  const reviews = tasks.flatMap(({ taskId, reviews: made }) =>
    made
      .filter(
        ({ tier, verdict }) =>
          tier === "high" &&
          verdict !== undefined &&
          inRange(verdict.at, range),
      )
      .map((value) => ({ task: taskId, value })),
  );
  const rules = rulesOf(reviews);
  const ruled = new Set(rules.flatMap((rule) => rule.tasks));
  return {
    reviews: countOf(reviews),
    escalated: countOf(
      reviews.filter(({ value }) => value.escalation === "used"),
    ),
    escalationMissing: countOf(
      reviews.filter(({ value }) => value.escalation === "missing"),
    ),
    rules,
    noRule: tasksOf(reviews.filter(({ task }) => !ruled.has(task))),
  };
}
