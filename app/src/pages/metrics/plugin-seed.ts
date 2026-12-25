/**
 * Made-up answers for the tab of a plugin's measures, one for each state. Every name is made up. The
 * numbers are made of made-up tasks, so a number, its days, its split and the tasks behind it agree.
 */
import type { ContributedPlugin } from "../../../../src/ui/server/api/contributions-types.ts";
import type {
  PluginMeasure,
  PluginMeasuresResponse,
} from "../../../../src/ui/server/api/plugin-measures-types.ts";
import { madeUpContributions, PLUGINS } from "../../contributions/seed.ts";
import { madeUpId, minutesAgo } from "../../data/made-up.ts";
import { LONG, UNBROKEN } from "../../kit/samples.ts";
import { RANGES } from "./choices.ts";
import { pluginMeasuresPath } from "./plugin-reads.ts";
import { READY } from "./seed.ts";

const FACTORY = madeUpId("storefront", 0);
const DAY = 86_400_000;
const NOW = Date.parse(minutesAgo(0));
const TODAY = Math.floor(NOW / DAY);
const WORKERS = ["implementer", "reviewer", "reporter"] as const;
const DAYS = { today: 1, "7d": 7, "30d": 30, "90d": 90, all: 120 } as const;

type Range = (typeof RANGES)[number]["value"];
type Split = PluginMeasuresResponse["split"];
type Declared = Pick<
  PluginMeasure,
  "id" | "label" | "about" | "unit" | "aggregate" | "better" | "stack"
> & {
  readonly splits: PluginMeasure["splits"];
  /** The value of a made-up task, by its place in the list; null where it has none. */
  readonly of: (at: number) => number | null;
};

/** One made-up task: when it is counted, and the worker it ran on. */
interface Counted {
  readonly at: number;
  readonly day: number;
  readonly worker: string;
}

/** More of them the nearer to today: 170 in 120 days. */
const TASKS: readonly Counted[] = Array.from({ length: 170 }, (_, at) => {
  const back = Math.floor((at * at) / 245 + (at % 3));
  return {
    at,
    day: TODAY - back,
    worker: WORKERS[(at * 7) % 5 < 3 ? 0 : (at % 2) + 1] ?? WORKERS[0],
  };
}).filter(({ day }) => TODAY - day < 120);

const QUALITY = "example.quality";
const SPLITS: PluginMeasure["splits"] = ["worker", "model"];
const PULLS = "Pull requests";

const MEASURES: readonly Declared[] = [
  {
    id: `${QUALITY}/shipped`,
    label: "Shipped",
    about: "Pull requests of the factory's tasks that were merged.",
    unit: "count",
    aggregate: "sum",
    better: "up",
    stack: PULLS,
    splits: SPLITS,
    of: (at) => (at % 9 === 4 ? null : at % 4 === 1 ? 0 : 1),
  },
  {
    id: `${QUALITY}/open`,
    label: "Still open",
    about: "Pull requests that are neither merged nor closed.",
    unit: "count",
    aggregate: "sum",
    stack: PULLS,
    splits: SPLITS,
    of: (at) => (at % 8 === 1 ? 1 : 0),
  },
  {
    id: `${QUALITY}/abandoned`,
    label: "Abandoned",
    about: "Pull requests that were closed and not merged.",
    unit: "count",
    aggregate: "sum",
    better: "down",
    stack: PULLS,
    splits: SPLITS,
    of: (at) => (at % 8 === 5 ? 1 : 0),
  },
  {
    id: `${QUALITY}/cycle`,
    label: "Time to merge",
    about: "From the request of the task to the merge of its pull request.",
    unit: "duration",
    aggregate: "median",
    better: "down",
    splits: SPLITS,
    of: (at) => (at % 9 === 4 ? null : (40 + ((at * 37) % 300)) * 60_000),
  },
  {
    id: `${QUALITY}/untouched`,
    label: "Merged without edits",
    about: "Of the merged pull requests, those nobody changed by hand.",
    unit: "share",
    aggregate: "share",
    better: "up",
    splits: SPLITS,
    of: (at) => (at % 9 === 4 ? null : at % 5 === 0 ? 0 : 1),
  },
  {
    id: `${QUALITY}/reverted`,
    label: "Reverted",
    about: "Of the merged pull requests, those that were taken back later.",
    unit: "share",
    aggregate: "share",
    better: "down",
    splits: SPLITS,
    of: (at) => (at % 13 === 6 ? 1 : 0),
  },
  {
    id: `${QUALITY}/hosting`,
    label: "Cost of previews",
    about: "What the previews of the pull requests cost to host.",
    unit: "money",
    aggregate: "sum",
    better: "down",
    splits: [],
    of: (at) => (at % 6 === 2 ? null : 0.4 + (at % 7) * 0.23),
  },
];

function together(how: Declared["aggregate"], values: readonly number[]) {
  if (values.length === 0) return null;
  const sum = values.reduce((all, value) => all + value, 0);
  if (how === "sum") return sum;
  if (how === "share") return sum / values.length;
  const sorted = values.toSorted((a, b) => a - b);
  const [low = 0, high = 0] = [
    sorted[Math.floor((sorted.length - 1) / 2)],
    sorted[Math.floor(sorted.length / 2)],
  ];
  return (low + high) / 2;
}

/** What is made of some of the tasks, between two days, both of them included. */
function over(measure: Declared, tasks: readonly Counted[]) {
  const between = (from: number, to: number) =>
    tasks.filter(({ day }) => day >= from && day <= to);
  const valuesOf = (some: readonly Counted[]) =>
    some.flatMap(({ at }) => measure.of(at) ?? []);
  const value = (from: number, to: number) =>
    together(measure.aggregate, valuesOf(between(from, to)));
  const figure = (from: number, to: number) => {
    const counted = valuesOf(between(from, to)).length;
    return {
      value: value(from, to),
      counted,
      without: between(from, to).length - counted,
    };
  };
  const trend = (from: number, to: number) => {
    const size = to - from + 1 > 14 ? 7 : 1;
    return Array.from(
      { length: Math.floor((to - from + 1) / size) },
      (_, back) => value(to + 1 - (back + 1) * size, to - back * size),
    ).toReversed();
  };
  return { value, figure, trend };
}

const nameOf = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);

function viewOf(
  measure: Declared,
  tasks: readonly Counted[],
  range: Range,
  split: Split,
): PluginMeasure {
  const { of: _of, ...declared } = measure;
  const from = TODAY - DAYS[range] + 1;
  const { value, figure, trend } = over(measure, tasks);
  const size = range === "all" ? 7 : 1;
  // A week starts on its Monday: the epoch was a Thursday.
  const start = size === 1 ? from : from - ((from + 3) % 7);
  return {
    ...declared,
    ...figure(from, TODAY),
    ...(range !== "all" && { previous: figure(from - DAYS[range], from - 1) }),
    points: Array.from(
      { length: Math.ceil((TODAY - start + 1) / size) },
      (_, at) => {
        const last = start + at * size + size - 1;
        return {
          day: nameOf(start + at * size),
          value: value(start + at * size, last),
          rolling: value(last - 6, last),
        };
      },
    ),
    trend: trend(from, TODAY),
    ...(measure.splits.some((one) => one === split) && {
      groups: WORKERS.map((key) => {
        const own = over(
          measure,
          tasks.filter(({ worker }) => worker === key),
        );
        return {
          key,
          ...own.figure(from, TODAY),
          trend: own.trend(from, TODAY),
        };
      }),
    }),
  };
}

const NAMES = [
  "Add a gift message field to checkout",
  "Round totals to the cent",
  "Index the search page",
  "Say why a card was refused",
];

function behindOf(
  measure: Declared,
  tasks: readonly Counted[],
  range: Range,
  row: string,
): NonNullable<PluginMeasuresResponse["behind"]> {
  const from = TODAY - DAYS[range] + 1;
  return {
    measure: measure.id,
    ...(row !== "" && { row }),
    tasks: tasks
      .filter(
        ({ day, worker }) => day >= from && (row === "" || worker === row),
      )
      .map(({ at, day }) => {
        const value = measure.of(at);
        return {
          task: `t-${String(at + 1).padStart(3, "0")}`,
          ...(at % 3 === 0 && { ticket: `X-${at + 100}` }),
          name: NAMES[at % NAMES.length] ?? "",
          at: new Date(day * DAY + 9 * 3_600_000).toISOString(),
          value,
          ...(value === null &&
            at % 2 === 0 && { why: "the pull request is not merged yet" }),
        };
      })
      .toSorted((a, b) => (b.value ?? -1) - (a.value ?? -1)),
  };
}

/** What a state has of its own. */
interface Given {
  readonly plugin?: { readonly id: string; readonly name: string };
  readonly group?: string;
  readonly measures?: readonly Declared[];
  readonly tasks?: readonly Counted[];
  readonly more?: Partial<PluginMeasuresResponse>;
}

const PLUGIN = { id: QUALITY, name: "Quality" };
const GROUP = "Productivity";

function answerOf(
  given: Given,
  asked: {
    range: Range;
    split: Split;
    worker?: string;
    measure?: Declared;
    row?: string;
  },
): [string, PluginMeasuresResponse] {
  const { plugin = PLUGIN, group = GROUP, measures = MEASURES } = given;
  const { range, split, worker = "", measure, row = "" } = asked;
  const tasks = (given.tasks ?? TASKS).filter(
    (task) => worker === "" || task.worker === worker,
  );
  return [
    pluginMeasuresPath(
      FACTORY,
      { plugin: plugin.id, name: group },
      { range, split, automation: "", worker, measure: measure?.id ?? "", row },
    ),
    {
      version: 0,
      now: minutesAgo(0),
      factory: FACTORY,
      plugin,
      group,
      range: {
        kind: range,
        label: RANGES.find(({ value }) => value === range)?.label ?? "",
        from: new Date((TODAY - DAYS[range] + 1) * DAY).toISOString(),
        to: minutesAgo(0),
        ...(range === "all" && { allTime: true }),
      },
      split,
      ...(worker !== "" && { worker }),
      workers: [...WORKERS],
      automations: ["Dependency updates"],
      step: range === "all" ? "week" : "day",
      state: "fresh",
      at: minutesAgo(4),
      measures: measures.map((one) => viewOf(one, tasks, range, split)),
      ...(measure !== undefined && {
        behind: behindOf(measure, tasks, range, row),
      }),
      ...given.more,
    },
  ];
}

/** The plugin as the list of what plugins add has it, with the groups its tabs are of. */
function listed(
  { id, name }: { readonly id: string; readonly name: string },
  groups: readonly string[],
): ContributedPlugin {
  const like = PLUGINS.find((plugin) => plugin.id === "example.checks");
  if (like?.enabled === undefined) throw new Error("the checks are enabled");
  return {
    ...like,
    id,
    name,
    asks: ["metrics:contribute", "tasks:delivery"],
    enabled: { ...like.enabled, declares: [], groups: [...groups] },
  };
}

/** What the frame asks of the plugins of the factory, with this one among them. */
const listOf = ({ plugin = PLUGIN, group = GROUP }: Given) =>
  madeUpContributions(FACTORY, { plugins: [listed(plugin, [group])] });

/** The answers of a state: each range, split and worker a reader of it can choose, and its tasks. */
function answersOf(given: Given): ReadonlyMap<string, object> {
  const { measures = MEASURES } = given;
  const splits = ["adapter", "worker"] as const;
  return new Map<string, object>([
    ...READY,
    ...listOf(given),
    ...RANGES.flatMap(({ value: range }) =>
      splits.map((split) => answerOf(given, { range, split })),
    ),
    answerOf(given, { range: "90d", split: "none" }),
    answerOf(given, { range: "90d", split: "adapter", worker: "reviewer" }),
    ...measures.flatMap((measure) => [
      answerOf(given, { range: "30d", split: "adapter", measure }),
      answerOf(given, { range: "90d", split: "adapter", measure }),
      answerOf(given, {
        range: "90d",
        split: "worker",
        measure,
        row: "reviewer",
      }),
    ]),
  ]);
}

export const PLUGIN_READY = answersOf({});

/** Paused a day ago: what it had answered is there, and says from when. */
export const PLUGIN_PAUSED = answersOf({
  more: { state: "stale", at: minutesAgo(60 * 26) },
});

/** Nothing was counted, and the plugin has never answered. */
export const PLUGIN_NOTHING = answersOf({ tasks: [] });

/** One measure without a split, of one task: the least a plugin can add. */
export const PLUGIN_ONE = answersOf({
  measures: MEASURES.slice(4, 5).map((measure) => ({ ...measure, splits: [] })),
  tasks: TASKS.slice(1, 2),
});

export const PLUGIN_LONG = answersOf({
  plugin: { id: QUALITY, name: UNBROKEN },
  measures: MEASURES.map((measure, at) => ({
    ...measure,
    // As long as a label may be.
    label: `${at}${at % 2 === 0 ? LONG : UNBROKEN}`.slice(0, 60),
    of: (task) => {
      const value = measure.of(task);
      return value === null || measure.unit === "share"
        ? value
        : value * 1_234_567;
    },
  })),
});

/** The list names the plugin, and the server has no numbers of it. */
export const PLUGIN_UNREAD = new Map<string, object>([...READY, ...listOf({})]);
