/**
 * The measures of the Metrics page, its cards and its tabs, as a registry
 * (docs/design/contributions.md): a measure has an id, a label, a unit, which way is better, and
 * where its value is read from the numbers of a set of tasks, with the tasks behind it. A tab is a
 * list of rows of cards, in the order of the design's board; the page draws whatever is listed
 * here, so a card is one more entry and a tab one more line of `TABS`. The runtime's own measures
 * are registered here the way a plugin's will be. How a measure is aggregated is the server's
 * (`src/numbers/report.ts`), and each may be split by worker, model or adapter.
 */
import type { GroupData, MeasureData, NamedData } from "./reads.ts";
import { durationText as durationOf, type Unit } from "./words.ts";

export interface Measure {
  readonly id: string;
  readonly label: string;
  readonly unit: Unit;
  readonly read: (group: GroupData) => MeasureData;
  /** Which way is good for it; without it a change is neither. */
  readonly better?: "up" | "down";
  /** The ids of the server's definitions that say what it means. Its own id without them. */
  readonly about?: readonly string[];
}

/** One of the numbers a reader looks for first, with the line under it. */
export interface Headline extends Measure {
  /** What the number is made of: `23 failed · 11 cancelled`. */
  readonly note: (group: GroupData) => string;
}

/** What a list of named measures is read from: the numbers of a period. */
interface Period {
  readonly total: GroupData;
  readonly denials: readonly NamedData[];
}

interface Titled {
  readonly id: string;
  readonly title: string;
  /** How many of the 24 columns of a row it takes. */
  readonly span: number;
}

export type Card =
  /** The parts of a whole, as one bar: how the tasks ended. */
  | (Titled & {
      readonly kind: "shares";
      readonly under: string;
      readonly parts: readonly {
        readonly measure: Measure;
        readonly tone: "ok" | "fail" | "off";
      }[];
    })
  /** Two or three numbers side by side. */
  | (Titled & {
      readonly kind: "figures";
      readonly under: (group: GroupData) => string;
      readonly items: readonly Measure[];
      readonly foot: string;
      /** A link of the design that the numbers read cannot fill yet. */
      readonly notBuilt?: string;
    })
  /** Counts as the rows of a table, each with the same for each task. */
  | (Titled & {
      readonly kind: "table";
      readonly what: string;
      readonly rows: readonly (Measure & {
        readonly each: (group: GroupData) => number | null;
      })[];
    })
  /** A count for each of several named things, as bars: the stages, the checks. */
  | (Titled & {
      readonly kind: "bars";
      readonly under: string;
      readonly read: (period: Period) => readonly NamedData[];
      /** The count of a row: the server's value, or how many tasks are behind it. */
      readonly count: "value" | "tasks";
      readonly tone?: "fail";
      readonly names?: "wide";
      readonly foot?: string;
      readonly notBuilt?: string;
      readonly empty: string;
    })
  /** Refused requests by their kind, each row opening to some of them. */
  | (Titled & { readonly kind: "denials"; readonly foot: string })
  /** The measures of each group of the split the reader chose. */
  | {
      readonly kind: "split";
      readonly id: string;
      readonly span: number;
      readonly listed: readonly Measure[];
      readonly time: Measure;
    };

export interface Tab {
  readonly id: string;
  readonly label: string;
  /** Without them, and without a body of its own, the tab is of the design and not built yet. */
  readonly headlines?: readonly Headline[];
  readonly rows?: readonly (readonly Card[])[];
  /** A tab whose body is its own and reads the spend of the factory (`spend-tabs.tsx`). */
  readonly spend?: true;
}

/** Whether a tab can be opened. */
export const isBuilt = (tab: Tab) =>
  tab.rows !== undefined || tab.spend === true;

const measure = (
  id: string,
  label: string,
  unit: Unit,
  read: Measure["read"],
): Measure => ({ id, label, unit, read });

const several = (count: number) => count.toLocaleString("en-US");

/** The tasks behind any of the measures, each once. */
const together = (measures: readonly MeasureData[]): string[] => [
  ...new Set(measures.flatMap(({ tasks }) => tasks)),
];

export const COMPLETED = measure(
  "completed",
  "Completed",
  "count",
  (g) => g.completed,
);
export const FAILED = measure("failed", "Failed", "count", (g) => g.failed);
export const CANCELLED = measure(
  "cancelled",
  "Cancelled",
  "count",
  (g) => g.cancelled,
);

/** Every task that reached an end: the three ways to end, together. */
const FINISHED: Measure = {
  id: "finished",
  label: "Tasks",
  unit: "count",
  about: ["completed", "failed", "cancelled"],
  better: "up",
  read: (g) => ({
    value: g.tasks,
    tasks: together([g.completed, g.failed, g.cancelled]),
  }),
};

const TIME_MEDIAN: Measure = {
  ...measure(
    "ttcMedian",
    "Median",
    "duration",
    (g) => g.timeToCompletion.median,
  ),
  better: "down",
};
const TIME_P90 = measure(
  "ttcP90",
  "90th percentile",
  "duration",
  (g) => g.timeToCompletion.p90,
);

type InterventionId = keyof GroupData["interventions"];

const intervention = (id: InterventionId, label: string) => ({
  ...measure(id, label, "count", (g) => g.interventions[id].count),
  each: (g: GroupData) => g.interventions[id].mean,
});

/** The kinds that make up every intervention: a gate answer is by a person or not, never both. */
const KINDS: readonly InterventionId[] = [
  "gateAnswers",
  "kickbacks",
  "retries",
  "cancels",
];

/** Every intervention, counted: the server's counts of the four kinds, added. */
const interventionsOf = (g: GroupData) =>
  KINDS.reduce((sum, id) => sum + (g.interventions[id].count.value ?? 0), 0);

/** `88 across 420 finished tasks`: every intervention, and the tasks they are spread over. */
export const acrossFinished = (g: GroupData) =>
  `${several(interventionsOf(g))} across ${several(g.tasks)} finished ${g.tasks === 1 ? "task" : "tasks"}`;

/** Interventions for each finished task: the server's means of the four kinds, added. */
const PER_TASK: Measure = {
  id: "interventionsPerTask",
  label: "Interventions per task",
  unit: "rate",
  about: KINDS,
  better: "down",
  read: (g) => {
    const means = KINDS.map((id) => g.interventions[id].mean);
    return {
      value: means.some((mean) => mean === null)
        ? null
        : means.reduce<number>((sum, mean) => sum + (mean ?? 0), 0),
      tasks: together(KINDS.map((id) => g.interventions[id].count)),
    };
  },
};

const HEADLINES: readonly Headline[] = [
  {
    ...FINISHED,
    label: "Tasks finished",
    note: (g) =>
      `${several(g.failed.value ?? 0)} failed · ${several(g.cancelled.value ?? 0)} cancelled`,
  },
  {
    ...TIME_MEDIAN,
    label: "Median time to completion",
    note: (g) => {
      const { value } = g.timeToCompletion.p90;
      return value === null
        ? "90th percentile not recorded"
        : `90th percentile ${durationOf(value)}`;
    },
  },
  {
    ...measure("clean", "Done autonomously", "share", (g) => g.clean.share),
    better: "up",
    note: (g) =>
      `${several(g.clean.share.tasks.length)} of ${several(g.clean.of)} ${g.clean.of === 1 ? "task" : "tasks"} that ended`,
  },
  { ...PER_TASK, note: acrossFinished },
];

const RELIABILITY: readonly (readonly Card[])[] = [
  [
    {
      kind: "shares",
      id: "ended",
      title: "Finished tasks",
      span: 14,
      under: "Every task that reached an end in the range, by how it ended",
      parts: [
        { measure: COMPLETED, tone: "ok" },
        { measure: FAILED, tone: "fail" },
        { measure: CANCELLED, tone: "off" },
      ],
    },
    {
      kind: "figures",
      id: "time",
      title: "Time to completion",
      span: 10,
      under: (g) => {
        const completed = g.completed.value ?? 0;
        return `${several(completed)} completed ${completed === 1 ? "task" : "tasks"}`;
      },
      items: [TIME_MEDIAN, TIME_P90],
      foot: "Wall time from start to finish of completed tasks, waiting at gates included.",
      notBuilt: "Show the slowest",
    },
  ],
  [
    {
      kind: "table",
      id: "interventions",
      title: "Human interventions",
      span: 12,
      what: "Kind",
      rows: [
        intervention("gateAnswersPerson", "Gate answers by a person"),
        intervention("gateAnswersNonInteractive", "Gate answers by a script"),
        intervention("kickbacks", "Kickbacks"),
        intervention("retries", "Retries"),
        intervention("cancels", "Cancels"),
      ],
    },
    {
      kind: "bars",
      id: "reworkStages",
      title: "Rework by stage",
      span: 12,
      under: "Stage visits above one: each is the task going back over work",
      read: ({ total }) => total.rework.stages,
      count: "value",
      empty: "No stage was visited twice.",
    },
  ],
  [
    {
      kind: "bars",
      id: "failedChecks",
      title: "Failed checks by name",
      span: 11,
      under: "Counted once per task",
      read: ({ total }) => total.rework.failedChecks,
      count: "tasks",
      tone: "fail",
      names: "wide",
      foot: "Tasks where the check failed at least once.",
      notBuilt: "Tasks by stage",
      empty: "No check failed.",
    },
    {
      kind: "denials",
      id: "denials",
      title: "Permission denials",
      span: 13,
      foot: "Tool requests the factory's permission policy refused. Open a kind to see up to 3 of its requests.",
    },
  ],
  [
    {
      kind: "split",
      id: "split",
      span: 24,
      listed: [FINISHED, COMPLETED, FAILED, CANCELLED],
      time: { ...TIME_MEDIAN, label: "Median time" },
    },
  ],
];

/**
 * The tabs, in the order of the design with no plugin enabled. A plugin's tab will be one more
 * line: Productivity is the Pull request outcomes plugin's. The page opens on `FIRST_TAB`, as the
 * design does with no plugin, wherever that tab stands in the row.
 */
export const FIRST_TAB = "reliability";

export const TABS: readonly Tab[] = [
  { id: "spend", label: "Spend", spend: true },
  { id: "efficiency", label: "Efficiency", spend: true },
  { id: "scorers", label: "Scorers" },
  { id: "autonomy", label: "Autonomy" },
  {
    id: "reliability",
    label: "Reliability",
    headlines: HEADLINES,
    rows: RELIABILITY,
  },
];

/** The ids of the server's definitions that a tab's numbers are explained by. */
export function definitionsOf(tab: Tab): string[] {
  const cards = (tab.rows ?? []).flat();
  const measures: readonly Measure[] = [
    ...(tab.headlines ?? []),
    ...cards.flatMap((card) => {
      if (card.kind === "shares") return card.parts.map((part) => part.measure);
      if (card.kind === "figures") return card.items;
      if (card.kind === "table") return card.rows;
      if (card.kind === "split") return [...card.listed, card.time];
      return [];
    }),
  ];
  const named = cards.flatMap((card) =>
    card.kind === "bars" || card.kind === "denials" ? [card.id] : [],
  );
  return [
    ...new Set([
      ...measures.flatMap(({ id, about }) => about ?? [id]),
      ...named,
    ]),
  ];
}
