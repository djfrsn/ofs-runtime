/**
 * What each number of one group says: its label and value in words, the
 * definition the server sent, the sample it is over, and why it could not be computed when its
 * value is null. The page computes no number: every value and every count of tasks here is one
 * the server sent.
 */
import type {
  InterventionView,
  MeasureView,
  NumbersGroupView,
} from "../../../../src/ui/server/api-types.ts";
import { estimatedNote, plural, turnsWithNoCost } from "../../format.ts";
import {
  costValue,
  countText,
  durationValue,
  estimatedValue,
  meanText,
  shareValue,
} from "./numbers-format.ts";

/** One number of a group, as its tile shows it. */
export interface NumberSpec {
  /** Names the number for tests and themes (`data-number`). */
  readonly id: string;
  readonly label: string;
  readonly value: string;
  readonly measure: MeasureView;
  readonly definition: string;
  /** What the number is over: "of 7 tasks that finished". */
  readonly sample: string;
  /** Shown under the value: the mean for each task, or a gap. */
  readonly note?: string | undefined;
  /** Why the number could not be computed; shown only when its value is null. */
  readonly why?: string | undefined;
}

/** The definitions the server sent, by number; a missing one is an empty line, never a guess. */
export type Definitions = Readonly<Partial<Record<string, string>>>;

export function definitionOf(definitions: Definitions, id: string): string {
  return definitions[id] ?? "";
}

const NO_COMPLETED =
  "No task completed in this range, so there is nothing to compute it over.";
const NO_FINISHED =
  "No task finished in this range, so there is nothing to compute it over.";
const NOT_IN_LOG = "The log reported none.";

function completedCount(group: NumbersGroupView): number {
  return group.completed.tasks.length;
}

/** Why a number over the completed tasks has no value: none completed, or the log has none. */
function completedWhy(group: NumbersGroupView): string {
  return completedCount(group) === 0 ? NO_COMPLETED : NOT_IN_LOG;
}

function overFinished(group: NumbersGroupView): string {
  return `over ${plural(group.tasks, "task")} that finished`;
}

function overCompleted(group: NumbersGroupView): string {
  return `over ${plural(completedCount(group), "completed task")} in this range`;
}

export function finishedSpecs(
  group: NumbersGroupView,
  definitions: Definitions,
): NumberSpec[] {
  const of = `of ${plural(group.tasks, "task")} that finished`;
  const spec = (id: "completed" | "failed" | "cancelled", label: string) => ({
    id,
    label,
    value: countText(group[id]),
    measure: group[id],
    definition: definitionOf(definitions, id),
    sample: of,
    why: NOT_IN_LOG,
  });
  return [
    spec("completed", "Completed"),
    spec("failed", "Failed"),
    spec("cancelled", "Cancelled"),
  ];
}

function costWhy(group: NumbersGroupView): string {
  return completedCount(group) === 0
    ? NO_COMPLETED
    : `None of the ${plural(completedCount(group), "completed task")} reported a cost.`;
}

function costSample(group: NumbersGroupView): string {
  const { sum } = group.cost;
  const completed = plural(completedCount(group), "completed task");
  return sum.value === null
    ? `over ${completed}`
    : `over ${sum.tasks.length} of ${completed}: those that reported a cost`;
}

export function costSpecs(
  group: NumbersGroupView,
  definitions: Definitions,
): NumberSpec[] {
  const { cost } = group;
  const turns = cost.turnsNotReported.value;
  const gap = turns !== null && turns > 0 ? turnsWithNoCost(turns) : undefined;
  const completed = `of ${plural(completedCount(group), "completed task")}`;
  // A sum that has an estimate beside it says so, so nobody reads one as the other.
  const alsoEstimated =
    cost.estimated.value === null
      ? undefined
      : estimatedNote(cost.estimated.value, cost.turnsEstimated.value ?? 0);
  const sumNote = [alsoEstimated, gap].filter((p) => p !== undefined);
  return [
    {
      id: "costSum",
      label: "Sum",
      value: costValue(cost.sum),
      measure: cost.sum,
      definition: definitionOf(definitions, "costSum"),
      sample: costSample(group),
      note:
        cost.sum.value === null || sumNote.length === 0
          ? undefined
          : sumNote.join(" · "),
      why: costWhy(group),
    },
    {
      id: "costEstimated",
      label: "Estimated, beside the sum",
      value: estimatedValue(cost.estimated),
      measure: cost.estimated,
      definition: definitionOf(definitions, "costEstimated"),
      sample: `in the agent turns ${completed}`,
      note: alsoEstimated,
      why: NOT_IN_LOG,
    },
    {
      id: "costMedian",
      label: "Median per task",
      value: costValue(cost.median),
      measure: cost.median,
      definition: definitionOf(definitions, "costMedian"),
      sample: costSample(group),
      why: costWhy(group),
    },
    {
      id: "costTasksNotReported",
      label: "Tasks that reported no cost",
      value: countText(cost.tasksNotReported),
      measure: cost.tasksNotReported,
      definition: definitionOf(definitions, "costTasksNotReported"),
      sample: completed,
      why: NOT_IN_LOG,
    },
    {
      id: "costTurnsNotReported",
      label: "Turns that reported no cost",
      value: countText(cost.turnsNotReported),
      measure: cost.turnsNotReported,
      definition: definitionOf(definitions, "costTurnsNotReported"),
      note: turns === null ? undefined : turnsWithNoCost(turns),
      sample: `in the agent turns ${completed}`,
      why: NOT_IN_LOG,
    },
  ];
}

type InterventionId = keyof NumbersGroupView["interventions"];

const INTERVENTIONS: ReadonlyArray<readonly [InterventionId, string]> = [
  ["gateAnswers", "Gate answers"],
  ["gateAnswersPerson", "Gate answers by a person"],
  ["gateAnswersNonInteractive", "Gate answers not a person’s"],
  ["kickbacks", "Kickbacks"],
  ["retries", "Retries"],
  ["cancels", "Cancels"],
];

export function interventionSpecs(
  group: NumbersGroupView,
  definitions: Definitions,
): NumberSpec[] {
  return INTERVENTIONS.map(([id, label]) => {
    const view: InterventionView = group.interventions[id];
    return {
      id,
      label,
      value: countText(view.count),
      measure: view.count,
      definition: definitionOf(definitions, id),
      note: meanText(view.mean),
      sample: overFinished(group),
      why: NOT_IN_LOG,
    };
  });
}

export function cleanSpecs(
  group: NumbersGroupView,
  definitions: Definitions,
): NumberSpec[] {
  return [
    {
      id: "clean",
      label: "Share of tasks that finished",
      value: shareValue(group.clean.share),
      measure: group.clean.share,
      definition: definitionOf(definitions, "clean"),
      sample: `of ${plural(group.clean.of, "task")} that finished`,
      why: group.clean.of === 0 ? NO_FINISHED : NOT_IN_LOG,
    },
  ];
}

export function timeSpecs(
  group: NumbersGroupView,
  definitions: Definitions,
): NumberSpec[] {
  const { median, p90 } = group.timeToCompletion;
  return [
    {
      id: "ttcMedian",
      label: "Median",
      value: durationValue(median),
      measure: median,
      definition: definitionOf(definitions, "ttcMedian"),
      sample: overCompleted(group),
      why: completedWhy(group),
    },
    {
      id: "ttcP90",
      label: "90th percentile",
      value: durationValue(p90),
      measure: p90,
      definition: definitionOf(definitions, "ttcP90"),
      sample: overCompleted(group),
      why: completedWhy(group),
    },
  ];
}

export function reworkSpecs(
  group: NumbersGroupView,
  definitions: Definitions,
): NumberSpec[] {
  const rejected = group.rework.rejectedOutputs;
  return [
    {
      id: "rejectedOutputs",
      label: "Rejected outputs",
      value: countText(rejected),
      measure: rejected,
      definition: definitionOf(definitions, "rejectedOutputs"),
      sample: `in ${plural(group.tasks, "task")} that finished`,
      why: NOT_IN_LOG,
    },
  ];
}
