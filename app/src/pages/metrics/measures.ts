/**
 * The measures of the Metrics page and its tabs, as a registry (docs/design/contributions.md): a
 * measure has an id, a label, a unit, and where its value is read from the numbers of a set of
 * tasks, with the tasks behind it. The page draws whatever is listed here, so a measure is one more
 * entry and a tab one more line of `TABS`. The runtime's own measures are registered here the way a
 * plugin's will be. How a measure is aggregated is the server's (`src/numbers/report.ts`), and each
 * may be split by worker, model or adapter.
 */
import type { GroupData, MeasureData, NamedData } from "./reads.ts";
import type { Unit } from "./words.ts";

export interface Measure {
  /** Also the id of its definition among those the server sends. */
  readonly id: string;
  readonly label: string;
  readonly unit: Unit;
  readonly read: (group: GroupData) => MeasureData;
  /** The same for each task of the range, where the server says it. */
  readonly mean?: (group: GroupData) => number | null;
}

/** What a list of named measures is read from: the numbers of a period. */
export interface Period {
  readonly total: GroupData;
  readonly denials: readonly NamedData[];
}

/** A number for each of several named things: the stages, the checks. */
export interface NamedMeasures {
  readonly id: string;
  /** What is named, over its column: `Stage`. */
  readonly what: string;
  readonly read: (period: Period) => readonly NamedData[];
}

/** A part of a tab, drawn from top to bottom in the order given. */
export type Part =
  /** The few numbers a reader looks for first, each on a card. */
  | { readonly kind: "stats"; readonly measures: readonly Measure[] }
  /** Measures as the rows of a table, and after them one row for each named thing. */
  | {
      readonly kind: "table";
      readonly id: string;
      readonly title: string;
      /** What a row is, over its first column. */
      readonly what: string;
      readonly rows: readonly Measure[];
      readonly named?: NamedMeasures;
      /** Why it may have no row, where all of its rows are named things. */
      readonly empty?: string;
    }
  /** The measures of each group of the split the reader chose. */
  | {
      readonly kind: "split";
      readonly id: string;
      /** Drawn as stacked bars, one bar a group. */
      readonly drawn: readonly Measure[];
      readonly listed: readonly Measure[];
    };

export interface Tab {
  readonly id: string;
  readonly label: string;
  /** Without parts the tab is of the design and not built yet. */
  readonly parts?: readonly Part[];
}

const measure = (
  id: string,
  label: string,
  unit: Unit,
  read: Measure["read"],
): Measure => ({ id, label, unit, read });

type InterventionId = keyof GroupData["interventions"];

const intervention = (id: InterventionId, label: string): Measure => ({
  id,
  label,
  unit: "count",
  read: (group) => group.interventions[id].count,
  mean: (group) => group.interventions[id].mean,
});

const COMPLETED = measure(
  "completed",
  "Completed",
  "count",
  (g) => g.completed,
);
const FAILED = measure("failed", "Failed", "count", (g) => g.failed);
const CANCELLED = measure(
  "cancelled",
  "Cancelled",
  "count",
  (g) => g.cancelled,
);
const CLEAN = measure(
  "clean",
  "Completed with no extra help",
  "share",
  (g) => g.clean.share,
);
const TIME_MEDIAN = measure(
  "ttcMedian",
  "Time to completion, median",
  "duration",
  (g) => g.timeToCompletion.median,
);
const TIME_P90 = measure(
  "ttcP90",
  "Time to completion, 90th percentile",
  "duration",
  (g) => g.timeToCompletion.p90,
);

const RELIABILITY: readonly Part[] = [
  {
    kind: "stats",
    measures: [COMPLETED, FAILED, CANCELLED, CLEAN, TIME_MEDIAN, TIME_P90],
  },
  {
    kind: "table",
    id: "interventions",
    title: "Interventions",
    what: "Kind",
    rows: [
      intervention("gateAnswers", "Gate answers"),
      intervention("gateAnswersPerson", "Gate answers by a person"),
      intervention("gateAnswersNonInteractive", "Gate answers not a person's"),
      intervention("kickbacks", "Kickbacks"),
      intervention("retries", "Retries"),
      intervention("cancels", "Cancels"),
      measure(
        "failedResolved",
        "Failed tasks resolved by hand",
        "count",
        (g) => g.failedResolved,
      ),
    ],
  },
  {
    kind: "table",
    id: "rework",
    title: "Rework by stage",
    what: "Stage",
    rows: [],
    named: {
      id: "reworkStages",
      what: "Stage",
      read: ({ total }) => total.rework.stages,
    },
    empty: "No stage was entered more than once.",
  },
  {
    kind: "table",
    id: "checks",
    title: "Failed checks and rejected outputs",
    what: "Check",
    rows: [
      measure(
        "rejectedOutputs",
        "Rejected outputs",
        "count",
        (g) => g.rework.rejectedOutputs,
      ),
    ],
    named: {
      id: "failedChecks",
      what: "Check",
      read: ({ total }) => total.rework.failedChecks,
    },
  },
  {
    kind: "table",
    id: "denials",
    title: "Permission denials",
    what: "Request",
    rows: [],
    named: {
      id: "denials",
      what: "Request",
      read: ({ denials }) => denials,
    },
    empty: "No request of an agent was refused.",
  },
  {
    kind: "split",
    id: "split",
    drawn: [COMPLETED, FAILED, CANCELLED],
    listed: [COMPLETED, FAILED, CANCELLED, CLEAN, TIME_MEDIAN],
  },
  // What the tasks cost is in today's Numbers, so it stays in reach until Efficiency is built.
  {
    kind: "table",
    id: "cost",
    title: "Cost of the completed tasks",
    what: "Number",
    rows: [
      measure("costSum", "Sum", "usd", (g) => g.cost.sum),
      measure(
        "costEstimated",
        "Estimated, beside the sum",
        "usd",
        (g) => g.cost.estimated,
      ),
      measure("costMedian", "Median per task", "usd", (g) => g.cost.median),
      measure(
        "costTasksNotReported",
        "Tasks with no cost reported",
        "count",
        (g) => g.cost.tasksNotReported,
      ),
      measure(
        "costTurnsNotReported",
        "Turns with no cost reported",
        "count",
        (g) => g.cost.turnsNotReported,
      ),
    ],
  },
];

/** The tabs, in the order of the design. A plugin's tab will be one more line. */
export const TABS: readonly Tab[] = [
  { id: "reliability", label: "Reliability", parts: RELIABILITY },
  { id: "efficiency", label: "Efficiency" },
];

/** Every measure of a tab's parts, each once, in the order they are drawn. */
export function measuresOf(parts: readonly Part[]): readonly Measure[] {
  const all = parts.flatMap((part) => {
    if (part.kind === "stats") return part.measures;
    if (part.kind === "table") return part.rows;
    return part.listed;
  });
  return all.filter(
    (one, at) => all.findIndex(({ id }) => id === one.id) === at,
  );
}
