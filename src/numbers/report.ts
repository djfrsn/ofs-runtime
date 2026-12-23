/**
 * The numbers of the control room's Numbers view (docs/ui.md, "Numbers"): what finished, what it
 * cost, what needed a person, how long it took, what had to be done again, and which commands an
 * agent was refused — over the tasks that finished in a time range, optionally split by worker,
 * model or adapter.
 *
 * Two pure steps, so a reader folds the log once and asks many questions of it:
 * `foldTaskNumbers` folds one event into one task's `TaskNumbers` (events in log order), and
 * `numbersReport` aggregates those facts over a range and a split.
 *
 * Nothing here reads a store, a file or a clock, and every number of the view comes from here:
 * the page computes none of its own. Each number's definition is in `NUMBER_DEFINITIONS`, which
 * the server sends with the numbers and docs/ui.md repeats word for word.
 *
 * A task counts in a range by the time of its **last terminal event**: the event that set its
 * final status (`completed`, `failed` or `cancelled`). A task that failed and was retried counts
 * by whatever finished it in the end, and a task still running counts in no range at all.
 */
import { emptyCost, mergeCost } from "./cost.js";
import {
  CRITERIA_DEFINITIONS,
  criteriaNumbers,
  type CriteriaNumbers,
} from "./criteria.js";
import type { TerminalStatus } from "./facts.js";
import { inRange, type TimeRange } from "./range.js";
import { median, percentile } from "./stats.js";
import {
  DENIAL_EXAMPLES,
  terminalAt,
  type TaskNumbers,
} from "./task-numbers.js";

/** What the numbers of 4 to 9 may be split by. */
const SPLIT_KINDS = ["none", "worker", "model", "adapter"] as const;
export type SplitKind = (typeof SPLIT_KINDS)[number];

/** The group of a task whose log does not say which worker, model or adapter ran it. */
export const NOT_RECORDED = "not recorded";

export function isSplitKind(value: string): value is SplitKind {
  return SPLIT_KINDS.some((kind) => kind === value);
}

/** One number and the tasks behind it. `value` is null when the log reported none (never 0). */
interface Measure {
  value: number | null;
  /** Task ids behind the number, sorted; the view links to the task list filtered to them. */
  tasks: string[];
}

/** A count of human interventions, with its mean over the tasks in the range. */
export interface Intervention {
  count: Measure;
  /** The count divided by the tasks in the range; null when there is no task. */
  mean: number | null;
}

/** A number about one named thing: a stage, a check or a class of refused request. */
interface NamedMeasure extends Measure {
  name: string;
}

/** Refused requests of one class, with examples of what was actually asked. */
interface DenialMeasure extends NamedMeasure {
  /** At most `DENIAL_EXAMPLES` requests as the log holds them, each cut at `DENIAL_EXAMPLE_CHARS`. */
  examples: string[];
}

/** Numbers 4 to 9 over one set of tasks: the whole range, or one group of a split. */
export interface NumbersGroup {
  /** `''` for every task in the range; otherwise the worker, model or adapter (or `not recorded`). */
  key: string;
  /** Tasks that finished in the range and fall in this group. */
  tasks: number;
  completed: Measure;
  failed: Measure;
  /**
   * How many of `failed` a person marked as finished by hand (`ofs resolve`, 335). They
   * are counted in `failed` as well: the factory did not finish them.
   */
  failedResolved: Measure;
  cancelled: Measure;
  cost: {
    sum: Measure;
    median: Measure;
    /** Sum of the cost the runtime estimated for turns that reported none; never part of `sum`. */
    estimated: Measure;
    /** Agent turns with an estimated cost. */
    turnsEstimated: Measure;
    tasksNotReported: Measure;
    turnsNotReported: Measure;
  };
  interventions: {
    gateAnswers: Intervention;
    gateAnswersPerson: Intervention;
    gateAnswersNonInteractive: Intervention;
    kickbacks: Intervention;
    retries: Intervention;
    cancels: Intervention;
  };
  /** Acceptance criteria per task, and what answers at gates did to them (`criteria.ts`). */
  criteria: CriteriaNumbers;
  /** The share (0 to 1) of the completed tasks with no intervention but a required gate answer. */
  clean: { share: Measure; of: number };
  /** Milliseconds from `task.created` to the completing event, over the completed tasks. */
  timeToCompletion: { median: Measure; p90: Measure };
  rework: {
    /** Visits above one, by stage, most first. */
    stages: NamedMeasure[];
    rejectedOutputs: Measure;
    /** Checks that did not pass, by name, most first. */
    failedChecks: NamedMeasure[];
  };
}

export interface NumbersReport {
  /** Tasks that finished in the range. */
  tasks: number;
  /** Numbers 4 to 9 over every task in the range. */
  total: NumbersGroup;
  /** One group per split value, most tasks first; empty when the split is `none`. */
  groups: NumbersGroup[];
  /** Permission denials by the class of the request, over the tasks in the range, most first. */
  denials: DenialMeasure[];
}

export interface ReportOptions {
  /** Which finishing times count; everything when absent. */
  range?: TimeRange;
  /** Default `none`. */
  split?: SplitKind;
}

function measure(value: number | null, tasks: Iterable<string>): Measure {
  return { value, tasks: [...tasks].toSorted() };
}

function intervention(
  count: number,
  tasks: Iterable<string>,
  inRangeTasks: number,
): Intervention {
  return {
    count: measure(count, tasks),
    mean: inRangeTasks === 0 ? null : count / inRangeTasks,
  };
}

/** The split value of a task: the worker, model or adapter of its last stage turn. */
export function splitKeyOf(t: TaskNumbers, split: SplitKind): string {
  if (split === "none") return "";
  const value =
    split === "worker" ? t.worker : split === "model" ? t.model : t.adapter;
  return value ?? NOT_RECORDED;
}

/** A count and the tasks behind it. */
interface Total {
  count: number;
  tasks: string[];
}

/** Tasks with a count above zero in `pick`, and the total of those counts. */
function totalOf(
  tasks: readonly TaskNumbers[],
  pick: (t: TaskNumbers) => number,
): Total {
  let count = 0;
  const ids: string[] = [];
  for (const t of tasks) {
    const n = pick(t);
    if (n <= 0) continue;
    count += n;
    ids.push(t.taskId);
  }
  return { count, tasks: ids.toSorted() };
}

/** Tasks whose named counts (checks, denials, stages) add up, keyed by name, most first. */
function byName(
  tasks: readonly TaskNumbers[],
  pick: (t: TaskNumbers) => Record<string, number>,
): NamedMeasure[] {
  const counts = new Map<string, { value: number; tasks: Set<string> }>();
  for (const t of tasks) {
    for (const [name, n] of Object.entries(pick(t))) {
      if (n <= 0) continue;
      const entry = counts.get(name) ?? { value: 0, tasks: new Set<string>() };
      entry.value += n;
      entry.tasks.add(t.taskId);
      counts.set(name, entry);
    }
  }
  return [...counts.entries()]
    .map(
      ([name, entry]): NamedMeasure => ({
        name,
        value: entry.value,
        tasks: [...entry.tasks].toSorted(),
      }),
    )
    .toSorted(
      (a, b) => (b.value ?? 0) - (a.value ?? 0) || a.name.localeCompare(b.name),
    );
}

/**
 * Refused requests by the class of the request, most first, each with up to `DENIAL_EXAMPLES`
 * examples of what was asked (the examples of the tasks in order, no repetition).
 */
function denialsOf(tasks: readonly TaskNumbers[]): DenialMeasure[] {
  const groups = new Map<
    string,
    { value: number; tasks: Set<string>; examples: string[] }
  >();
  for (const t of tasks) {
    for (const [name, group] of Object.entries(t.denials)) {
      if (group.count <= 0) continue;
      const entry = groups.get(name) ?? {
        value: 0,
        tasks: new Set<string>(),
        examples: [],
      };
      entry.value += group.count;
      entry.tasks.add(t.taskId);
      for (const example of group.examples) {
        if (
          entry.examples.length < DENIAL_EXAMPLES &&
          !entry.examples.includes(example)
        )
          entry.examples.push(example);
      }
      groups.set(name, entry);
    }
  }
  return [...groups.entries()]
    .map(
      ([name, entry]): DenialMeasure => ({
        name,
        value: entry.value,
        tasks: [...entry.tasks].toSorted(),
        examples: entry.examples,
      }),
    )
    .toSorted(
      (a, b) => (b.value ?? 0) - (a.value ?? 0) || a.name.localeCompare(b.name),
    );
}

/** Stage visits above one: a stage a task entered three times adds 2. */
function reworkByStage(tasks: readonly TaskNumbers[]): NamedMeasure[] {
  return byName(tasks, (t) =>
    Object.fromEntries(
      Object.entries(t.visits).map(([stage, visits]) => [
        stage,
        Math.max(0, visits - 1),
      ]),
    ),
  );
}

/**
 * A completed task whose only human intervention was a gate answer the blueprint required: no
 * kickback, no retry, no cancel, and no answer to a gate the worker asked for mid-work.
 */
function isClean(t: TaskNumbers): boolean {
  return (
    t.status === "completed" &&
    t.kickbacks === 0 &&
    t.retries === 0 &&
    t.cancels === 0 &&
    t.gateAnswers.requested === 0
  );
}

function groupOf(key: string, tasks: readonly TaskNumbers[]): NumbersGroup {
  const withStatus = (status: TerminalStatus): Measure => {
    const of = tasks.filter((t) => t.status === status);
    return measure(
      of.length,
      of.map((t) => t.taskId),
    );
  };
  const completedTasks = tasks.filter((t) => t.status === "completed");
  // Resolved failures are a share of the failures, not a status of their own (335).
  const resolvedFailures = tasks.filter(
    (t) => t.status === "failed" && t.resolved,
  );

  const sum = emptyCost();
  for (const t of completedTasks) mergeCost(sum, t.cost);
  const perTaskCost = completedTasks.filter((t) => t.cost.usd !== null);
  // No cost at all, whether its turns reported none or it had no turn to report one. A task whose
  // turns were estimated has a cost, so it is not one of these (362).
  const noCost = completedTasks.filter(
    (t) => t.cost.usd === null && t.cost.estimatedUsd === null,
  );
  const estimatedTasks = completedTasks.filter((t) => t.cost.estimated > 0);

  const durations: number[] = [];
  const timedIds: string[] = [];
  for (const t of completedTasks) {
    const end = terminalAt(t);
    if (end === undefined || t.createdAt === undefined) continue;
    const start = Date.parse(t.createdAt);
    if (Number.isNaN(start)) continue;
    durations.push(Math.max(0, end - start));
    timedIds.push(t.taskId);
  }

  const gateAnswers = totalOf(tasks, (t) => t.gateAnswers.total);
  const person = totalOf(tasks, (t) => t.gateAnswers.person);
  const scripted = totalOf(tasks, (t) => t.gateAnswers.nonInteractive);
  const kickbacks = totalOf(tasks, (t) => t.kickbacks);
  const retries = totalOf(tasks, (t) => t.retries);
  const cancels = totalOf(tasks, (t) => t.cancels);
  const rejected = totalOf(tasks, (t) => t.rejectedOutputs);
  const clean = completedTasks.filter(isClean);

  return {
    key,
    tasks: tasks.length,
    completed: withStatus("completed"),
    failed: withStatus("failed"),
    failedResolved: measure(
      resolvedFailures.length,
      resolvedFailures.map((t) => t.taskId),
    ),
    cancelled: withStatus("cancelled"),
    cost: {
      // The tasks behind the sum are the completed tasks that reported a cost — and, when none
      // did, the completed tasks themselves, so that "not reported" still leads to the tasks it
      // is about instead of nowhere (decision 193).
      sum: measure(
        sum.usd,
        (perTaskCost.length > 0 ? perTaskCost : completedTasks).map(
          (t) => t.taskId,
        ),
      ),
      median: measure(
        median(
          perTaskCost.flatMap((t) => (t.cost.usd === null ? [] : [t.cost.usd])),
        ),
        perTaskCost.map((t) => t.taskId),
      ),
      // Kept apart from the sum: an estimate is not a reported cost (362).
      estimated: measure(
        sum.estimatedUsd,
        estimatedTasks.map((t) => t.taskId),
      ),
      turnsEstimated: measure(
        sum.estimated,
        estimatedTasks.map((t) => t.taskId),
      ),
      tasksNotReported: measure(
        noCost.length,
        noCost.map((t) => t.taskId),
      ),
      turnsNotReported: measure(
        sum.notReported,
        completedTasks
          .filter((t) => t.cost.notReported > 0)
          .map((t) => t.taskId),
      ),
    },
    interventions: {
      gateAnswers: intervention(
        gateAnswers.count,
        gateAnswers.tasks,
        tasks.length,
      ),
      gateAnswersPerson: intervention(person.count, person.tasks, tasks.length),
      gateAnswersNonInteractive: intervention(
        scripted.count,
        scripted.tasks,
        tasks.length,
      ),
      kickbacks: intervention(kickbacks.count, kickbacks.tasks, tasks.length),
      retries: intervention(retries.count, retries.tasks, tasks.length),
      cancels: intervention(cancels.count, cancels.tasks, tasks.length),
    },
    criteria: criteriaNumbers(tasks),
    clean: {
      share: measure(
        completedTasks.length === 0
          ? null
          : clean.length / completedTasks.length,
        clean.map((t) => t.taskId),
      ),
      of: completedTasks.length,
    },
    timeToCompletion: {
      median: measure(median(durations), timedIds),
      p90: measure(percentile(durations, 0.9), timedIds),
    },
    rework: {
      stages: reworkByStage(tasks),
      rejectedOutputs: measure(rejected.count, rejected.tasks),
      failedChecks: byName(tasks, (t) => t.failedChecks),
    },
  };
}

/** The whole report over the tasks that finished in `options.range`. */
export function numbersReport(
  tasks: Iterable<TaskNumbers>,
  options: ReportOptions = {},
): NumbersReport {
  const split = options.split ?? "none";
  const picked: TaskNumbers[] = [];
  for (const t of tasks) {
    const end = terminalAt(t);
    if (end === undefined) continue;
    if (options.range !== undefined && !inRange(end, options.range)) continue;
    picked.push(t);
  }
  picked.sort((a, b) => a.taskId.localeCompare(b.taskId));

  const groups: NumbersGroup[] = [];
  if (split !== "none") {
    const byKey = new Map<string, TaskNumbers[]>();
    for (const t of picked) {
      const key = splitKeyOf(t, split);
      const list = byKey.get(key) ?? [];
      list.push(t);
      byKey.set(key, list);
    }
    for (const [key, list] of byKey) groups.push(groupOf(key, list));
    groups.sort((a, b) => b.tasks - a.tasks || a.key.localeCompare(b.key));
  }

  return {
    tasks: picked.length,
    total: groupOf("", picked),
    groups,
    denials: denialsOf(picked),
  };
}

// ---------------------------------------------------------------------------
// What each number means
// ---------------------------------------------------------------------------

/**
 * One line per number, as the code above computes it. The server sends these with the numbers, so
 * the page never words a definition of its own; docs/ui.md repeats them word for word (a test
 * checks that).
 */
export const NUMBER_DEFINITIONS = {
  range:
    "A task counts in a range by the time of its last terminal event: the event that set its final status of completed, failed or cancelled.",
  scope: "One registered factory, or every registered factory together.",
  split:
    "The worker, model or adapter of the task’s last stage turn (a judge’s turn does not count); a task whose log records none is in the group “not recorded”.",
  completed:
    "Tasks whose last terminal event in the range set the status completed.",
  failed: "Tasks whose last terminal event in the range set the status failed.",
  failedResolved:
    "Failed tasks in the range a person marked as finished by hand (ofs resolve) and has not retried since. They are counted as failed as well: the factory did not finish them.",
  cancelled:
    "Tasks whose last terminal event in the range set the status cancelled.",
  costSum:
    "The sum of usage.costUsd over every agent turn of the completed tasks in the range, judge turns included; a turn whose adapter reported no cost is never counted as zero, and a cost the runtime estimated is counted under “Estimated” instead, never here. It links to the completed tasks that reported a cost, or, when none did, to the completed tasks themselves.",
  costMedian:
    "The middle per-task cost of the completed tasks that reported one, the mean of the two middle ones when their number is even.",
  costEstimated:
    "The sum of usage.estimatedCostUsd over the agent turns whose adapter reported no cost and whose model has a price: what the runtime worked out from the turn's tokens, not a cost anybody reported. It is never part of the sum above, and a reported cost is never estimated over.",
  costTasksNotReported:
    "Completed tasks in the range with neither a reported nor an estimated cost, a task whose agent turns have neither and a task with no agent turn alike.",
  costTurnsNotReported:
    "Agent turns of the completed tasks in the range with neither a reported cost nor a price to estimate one from. A turn with an estimate is not one of these.",
  gateAnswers:
    "gate.answered events of the tasks in the range; the mean is that count divided by the tasks in the range.",
  gateAnswersPerson:
    "Gate answers recorded as typed by a person in an interactive terminal.",
  gateAnswersNonInteractive:
    "Gate answers recorded as non-interactive, or from a script, test, CI or bot channel or operator: counted apart and never as a person’s.",
  ...CRITERIA_DEFINITIONS,
  kickbacks:
    "edge.chosen events marked kickback: an edge that followed a gate answer and sent the work back, to a stage the task had already passed or after an answer its gate declares as a rework.",
  retries: "task.retried events: a person made a failed task runnable again.",
  cancels: "task.cancelled events: a person stopped a task.",
  clean:
    "The share of the completed tasks in the range with no kickback, no retry, no cancel and no answer to a gate the worker asked for mid-work.",
  ttcMedian:
    "The middle time from task.created to the completing event, over the completed tasks in the range.",
  ttcP90:
    "The time from task.created to the completing event at the 90th percentile by nearest rank: the value at position ceil(0.9 × n) of the sorted times.",
  rework:
    "Rework is stage visits above one, summed over the stages: a stage a task entered three times adds 2. A retry, a rejected output and a failed check are counted on their own and are not rework.",
  reworkStages:
    "Visits of each stage above one, summed over the tasks in the range: a stage a task entered three times adds 2.",
  rejectedOutputs:
    "output.rejected events: a stage result the runtime sent back, because it did not match the output schema or because a check failed.",
  failedChecks: "check.ran events with passed false, by check name.",
  denials:
    "permission.decided events with the decision denied, by the class of the request: the first simple command of the line (wrappers and assignments skipped, a shell keyword as “shell <keyword>”), or, when the request named no command, the tool and whether its target was inside or outside the task’s workspace. No group holds a path of this machine; each row opens to show up to three of the requests as they were asked.",
} as const satisfies Record<string, string>;
