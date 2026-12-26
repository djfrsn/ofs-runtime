/**
 * The measures of the Metrics page, its cards and its tabs, as a registry
 * (docs/design/contributions.md): a measure has an id, a label, a unit, which way is better, and
 * where its value is read from the numbers of a set of tasks, with the tasks behind it. A tab is a
 * list of rows of cards, in the order of the design's board; the page draws whatever is listed
 * here, so a card is one more entry and a tab one more line of `TABS`. How a measure is aggregated
 * is the server's (`src/numbers/report.ts`), and each may be split by worker, model or adapter. The
 * groups of the plugins' measures come after the runtime's own tabs (`tabsWith`): what is in one is
 * declared by the plugin, and drawn by `plugin-tab.tsx`.
 */
import type { PluginData } from "../../contributions/reads.ts";
import type { PageId } from "../../shell/address.ts";
import type { Shows } from "../../shell/experimental.ts";
import type {
  GroupData,
  MeasureData,
  NamedData,
  NumbersData,
} from "./reads.ts";
import type { Unit } from "./words.ts";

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

/** What a list of named measures is read from: the numbers of a period. */
interface Period {
  readonly total: GroupData;
  readonly denials: readonly NamedData[];
  readonly highRisk?: NumbersData["highRisk"];
}

/** A link at the foot of a card: the tasks behind it, listed in an order of their own. */
export interface CardLink {
  readonly text: string;
  /** The order of the Tasks page they are opened in. */
  readonly sort: "slowest" | "stage";
  readonly read: (group: GroupData) => readonly string[];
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
      readonly link?: CardLink;
    })
  /** A count for each of several named things, as bars: the stages, the checks. */
  | (Titled & {
      readonly kind: "bars";
      readonly under: string;
      /** Undefined where the server does not say it. */
      readonly read: (period: Period) => readonly NamedData[] | undefined;
      /** The count of a row: the server's value, or how many tasks are behind it. */
      readonly count: "value" | "tasks";
      /** The names of the rows are stages: each is said as a person reads it. */
      readonly of?: "stages";
      readonly tone?: "fail";
      readonly names?: "wide";
      readonly foot?: string;
      readonly link?: CardLink;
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

/** A group of a plugin's measures: by the plugin's id, and by the name of the group. */
export interface GroupPlace {
  readonly plugin: string;
  readonly name: string;
}

export interface Tab {
  readonly id: string;
  readonly label: string;
  /** The page of the feature it is of, where it is shown only with that (`shell/experimental.ts`). */
  readonly of?: PageId;
  /** It is a plugin's: its tab has the mark of one. */
  readonly plugin?: true;
  /**
   * The ids of the server's definitions behind a first section of its own, over the cards: how
   * often a person was needed (`autonomy.tsx`).
   */
  readonly autonomy?: readonly string[];
  /** Without them, and without a body of its own, the tab is of the design and not built yet. */
  readonly rows?: readonly (readonly Card[])[];
  /** A tab whose body is its own and reads the spend of the factory (`spend-tabs.tsx`). */
  readonly spend?: true;
  /** The group of a plugin's measures the tab shows (`plugin-tab.tsx`). */
  readonly group?: GroupPlace;
}

/** Whether a tab can be opened. */
export const isBuilt = (tab: Tab) =>
  tab.rows !== undefined || tab.spend === true || tab.group !== undefined;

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

type HighRiskData = NonNullable<NumbersData["highRisk"]>;

const counted = (
  name: string,
  { count, tasks }: HighRiskData["reviews"],
): NamedData => ({ name, value: count, tasks });

/** What the reviews at high risk ran on; nothing where there was none. */
const ranOn = ({ reviews, escalated, escalationMissing }: HighRiskData) =>
  reviews.count === 0
    ? []
    : [
        counted("on the escalation", escalated),
        counted("no escalation to run on", escalationMissing),
      ];

/** The rules that made tasks high, each with what it matched, and the tasks that none did. */
const highRules = ({ rules, noRule }: HighRiskData) => [
  ...rules.map((one) =>
    counted(`rule ${one.rule}: ${one.matched.join(", ")}`, one),
  ),
  ...(noRule.count === 0 ? [] : [counted("no rule", noRule)]),
];

/** What the server's definitions call the numbers of the tab's first section. */
const AUTONOMY = [
  "clean",
  "hands",
  "handKinds",
  "changesOfMind",
  "mindKinds",
  "workBetweenInterrupts",
  "days",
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
      link: {
        text: "Show the slowest",
        sort: "slowest",
        read: (g) => TIME_MEDIAN.read(g).tasks,
      },
    },
  ],
  [
    {
      kind: "bars",
      id: "reworkStages",
      title: "Rework by stage",
      span: 12,
      under:
        "Stage visits above one: going back once adds one at every stage done again",
      read: ({ total }) => total.rework.stages,
      of: "stages",
      count: "value",
      empty: "No stage was visited twice.",
    },
    {
      kind: "bars",
      id: "failedChecks",
      title: "Failed checks by name",
      span: 12,
      under: "Counted once per task",
      read: ({ total }) => total.rework.failedChecks,
      count: "tasks",
      tone: "fail",
      names: "wide",
      foot: "Tasks where the check failed at least once.",
      link: {
        text: "Tasks by stage",
        sort: "stage",
        read: (g) => together(g.rework.failedChecks),
      },
      empty: "No check failed.",
    },
  ],
  [
    {
      kind: "bars",
      id: "highRisk",
      title: "Reviews at high risk",
      span: 12,
      under: "Whether a stronger reviewer was there to take them",
      read: ({ highRisk }) => highRisk && ranOn(highRisk),
      count: "value",
      names: "wide",
      foot: "Every review with a verdict in the range, also of a task that has not finished.",
      empty: "No review was at high risk.",
    },
    {
      kind: "bars",
      id: "highRules",
      title: "What made tasks high risk",
      span: 12,
      under: "Tasks of these reviews, each counted once for a rule",
      read: ({ highRisk }) => highRisk && highRules(highRisk),
      count: "value",
      names: "wide",
      foot: "The rules by their number in the factory's file, with what they matched.",
      empty: "No review was at high risk.",
    },
  ],
  [
    {
      kind: "denials",
      id: "denials",
      title: "Permission denials",
      span: 24,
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
 * The tabs, in the order of the design. Productivity is a plugin's in the design, and has the mark
 * of one. The page opens on `FIRST_TAB`, wherever that tab stands in the row.
 */
export const FIRST_TAB = "reliability";

export const TABS: readonly Tab[] = [
  { id: "spend", label: "Spend", spend: true },
  { id: "efficiency", label: "Efficiency", spend: true },
  { id: "productivity", label: "Productivity", plugin: true },
  { id: "scorers", label: "Scorers", of: "scorers" },
  { id: "autonomy", label: "Autonomy" },
  {
    id: "reliability",
    label: "Reliability",
    autonomy: AUTONOMY,
    rows: RELIABILITY,
  },
];

/**
 * The runtime's own tabs, and after them one for each group of measures of a plugin that is enabled
 * for the factory. A group is its plugin's alone: of two tabs of one name each plugin's has the
 * plugin's name after it. The tab of the design that is a plugin's gives way to a plugin that has it.
 */
export function tabsWith(
  plugins: readonly PluginData[],
  shows: Shows,
): readonly Tab[] {
  const groups = plugins.flatMap(({ id, name, enabled }) =>
    (enabled?.groups ?? []).map((group) => ({ id, group, from: name })),
  );
  const own = TABS.filter(
    ({ plugin, label, of }) =>
      (of === undefined || shows(of)) &&
      (plugin !== true || !groups.some(({ group }) => group === label)),
  );
  const labels = [
    ...own.map(({ label }) => label),
    ...groups.map(({ group }) => group),
  ];
  return [
    ...own,
    ...groups.map(({ id, group, from }): Tab => {
      const alone = labels.filter((label) => label === group).length === 1;
      return {
        id: `${id}/${group}`,
        label: alone ? group : `${group} (${from})`,
        plugin: true,
        group: { plugin: id, name: group },
      };
    }),
  ];
}

/** The ids of the server's definitions that a tab's numbers are explained by. */
export function definitionsOf(tab: Tab): string[] {
  const cards = (tab.rows ?? []).flat();
  const measures: readonly Measure[] = cards.flatMap((card) => {
    if (card.kind === "shares") return card.parts.map((part) => part.measure);
    if (card.kind === "figures") return card.items;
    if (card.kind === "split") return [...card.listed, card.time];
    return [];
  });
  const named = cards.flatMap((card) =>
    card.kind === "bars" || card.kind === "denials" ? [card.id] : [],
  );
  return [
    ...new Set([
      ...(tab.autonomy ?? []),
      ...measures.flatMap(({ id, about }) => about ?? [id]),
      ...named,
    ]),
  ];
}
