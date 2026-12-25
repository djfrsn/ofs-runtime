/**
 * `GET /api/plugin-measures`: the numbers of one group of a plugin's measures over one factory,
 * which Metrics draws as a tab (docs/plugins.md, "Measures"). It reads the values the host stored
 * and starts no plugin, so one that is slow or broken costs the page nothing: the answer says when
 * the plugin last answered.
 *
 * Every number comes from `src/numbers/plugin-measures.ts`; this route only chooses the range, the
 * split and the tasks.
 *
 *   ?factory=<id>&plugin=<id>&group=<name>   (required)
 *   ?range=today|7d|30d|90d|all              (default 7d)
 *   ?split=none|worker|model|adapter         (default none)
 *   ?worker=<name>                           (default: the tasks of every worker)
 *   ?automation=<name>                       (default: every task, however it was started)
 *   ?measure=<id>[&row=<key>]                the tasks behind one number, those of a row of the split
 *
 * The answer is parsed through its own strict schema (`plugin-measures-types.ts`).
 */
import {
  measureBehind,
  measureGroups,
  measureNumber,
  measurePoints,
  measureSpan,
  measureTrend,
  previousRangeOf,
  rangeOf,
  splitKey,
  withEnded,
  type Span,
  type SplitKind,
  type TaskNumbers,
  type TaskValue,
  type TimeRange,
} from "../../../numbers/index.js";
import {
  type ExtensionStore,
  readStore,
} from "../../../plugins/extension-store.js";
import { fits, measureSchema } from "../../../plugins/measures.js";
import type { MeasureDeclaration } from "../../../plugins/protocol.js";
import {
  bindingsOf,
  listPlugins,
  readLastRun,
} from "../../../plugins/store.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";
import {
  factoryParam,
  narrowedBy,
  rangeParam,
  rangeViewOf,
  splitParam,
} from "./numbers.js";
import {
  PLUGIN_MEASURES_VERSION,
  type PluginMeasure,
  pluginMeasuresAnswer,
  type PluginMeasuresResponse,
} from "./plugin-measures-types.js";

/** What the store has of the plugin's measures. */
interface Stored {
  readonly state: "fresh" | "stale";
  /** When it last answered: a delivery, a job, or a record it was kept with. */
  readonly at: string | undefined;
  /** One entry for each task that has a record, by the id of the measure. */
  readonly values: ReadonlyMap<string, readonly TaskValue[]>;
}

const NOTHING: Stored = { state: "fresh", at: undefined, values: new Map() };

function storedOf(
  store: ExtensionStore,
  plugin: string,
  declared: readonly MeasureDeclaration[],
): Stored {
  const delivery = store.delivery(plugin);
  const answered = [...store.jobs.of(plugin).values()].flatMap(
    ({ endedAt, error }) =>
      endedAt === undefined || error !== undefined ? [] : [endedAt],
  );
  if (delivery.lastAt !== undefined) answered.push(delivery.lastAt);
  const values = new Map(
    declared.map(({ id }): [string, TaskValue[]] => [id, []]),
  );
  for (const { record, storedAt } of store.records({
    plugin,
    record: "measure",
  })) {
    answered.push(storedAt);
    // The store outlives a schema and a declaration: what is no value now is none.
    const { success, data } = measureSchema.safeParse(record);
    const measure = declared.find(({ id }) => id === data?.measure);
    if (!success || measure === undefined) continue;
    const { task, time, value, unknown } = data;
    values.get(measure.id)?.push({
      task,
      at: Date.parse(time),
      value: value !== undefined && fits(measure, value) ? value : null,
      ...(unknown !== undefined && { why: unknown }),
    });
  }
  return {
    state: delivery.failures > 0 ? "stale" : "fresh",
    at: answered.toSorted().at(-1),
    values,
  };
}

/** The measures a plugin that is enabled for the factory declared in the group asked for. */
function groupOf(ctx: UiContext, url: URL, factory: string) {
  const { env } = ctx.home;
  const asked = url.searchParams.get("plugin") ?? "";
  const group = url.searchParams.get("group") ?? "";
  // Looked for in the list: the name asked for is never part of a path.
  const found = listPlugins(env).find(({ manifest }) => manifest.id === asked);
  const enabled =
    found !== undefined &&
    bindingsOf(asked, env).some((bound) => bound.factory.id === factory);
  const measures = enabled
    ? (readLastRun(asked, factory, env)?.registered?.measures ?? []).filter(
        (measure) => measure.group === group,
      )
    : [];
  if (found === undefined || measures.length === 0)
    throw new HttpError(404, "no such measures");
  const { id, name } = found.manifest;
  return { plugin: { id, name }, group, measures };
}

/** The tasks of the factory, or why they cannot be read. */
function tasksOf(ctx: UiContext, factory: string) {
  const entry = ctx.home.factories().find(({ id }) => id === factory);
  const problem = ctx.home
    .problems()
    .find(({ entry: failed }) => failed.id === factory)?.problem;
  return {
    numbers:
      entry === undefined
        ? new Map<string, TaskNumbers>()
        : ctx.numbers(entry).tasks,
    /** What the tasks are called: read only where they are listed. */
    names: () => (entry === undefined ? undefined : ctx.spend(entry).tasks),
    unreadable:
      problem === undefined || problem.kind === "missing"
        ? undefined
        : { kind: problem.kind, message: problem.message },
  };
}

type Tasks = ReturnType<typeof tasksOf>;

/** What every number of the answer is made with. */
interface Asked {
  readonly range: TimeRange;
  readonly previous: TimeRange | undefined;
  readonly split: SplitKind;
  readonly over: Span;
  readonly keyOf: (entry: TaskValue) => string;
}

const supports = (
  { splits = [] }: MeasureDeclaration,
  split: SplitKind,
): boolean => splits.some((one) => one === split);

function measureView(
  declared: MeasureDeclaration,
  entries: readonly TaskValue[],
  { range, previous, split, over, keyOf }: Asked,
): PluginMeasure {
  const { id, label, about, unit, aggregate, better, stack, splits } = declared;
  return {
    id,
    label,
    about,
    unit,
    aggregate,
    ...(better !== undefined && { better }),
    ...(stack !== undefined && { stack }),
    splits: [...(splits ?? [])],
    ...measureNumber(entries, aggregate, range),
    ...(previous !== undefined && {
      previous: measureNumber(entries, aggregate, previous),
    }),
    points: measurePoints(entries, aggregate, range, over),
    trend: measureTrend(entries, aggregate, range, over),
    ...(supports(declared, split) && {
      groups: measureGroups(entries, aggregate, range, { keyOf, over }),
    }),
  };
}

/** The tasks behind the number of a measure, or behind that of one row of its split. */
function behindOf(
  url: URL,
  measures: readonly MeasureDeclaration[],
  entriesOf: (id: string) => readonly TaskValue[],
  { range, split, keyOf }: Asked,
  names: Tasks["names"],
): PluginMeasuresResponse["behind"] {
  const id = url.searchParams.get("measure") ?? "";
  if (id === "") return undefined;
  const measure = measures.find((one) => one.id === id);
  if (measure === undefined) throw new HttpError(404, "no such measure");
  const row = url.searchParams.get("row") ?? "";
  if (row !== "" && !supports(measure, split))
    throw new HttpError(400, "the measure has no such split");
  const called = names();
  const entries = entriesOf(id);
  const own =
    row === "" ? entries : entries.filter((entry) => keyOf(entry) === row);
  return {
    measure: id,
    ...(row !== "" && { row }),
    tasks: measureBehind(own, range).map(({ task, at, value, why }) => {
      const known = called?.get(task);
      const name = known?.name ?? known?.title;
      const standIn = known?.standIn === true || known?.name === undefined;
      return {
        task,
        ...(known?.ticket !== undefined && { ticket: known.ticket }),
        ...(name !== undefined && { name, ...(standIn && { standIn }) }),
        at: new Date(at).toISOString(),
        value,
        ...(why !== undefined && { why }),
      };
    }),
  };
}

function pluginMeasures(ctx: UiContext, url: URL): PluginMeasuresResponse {
  const factory = factoryParam(ctx, url);
  if (factory === null) throw new HttpError(400, "factory is required");
  const kind = rangeParam(url);
  const split = splitParam(url);
  const { plugin, group, measures } = groupOf(ctx, url, factory);
  const { numbers, names, unreadable } = tasksOf(ctx, factory);
  const stored =
    readStore(factory, ctx.home.env, (store) =>
      storedOf(store, plugin.id, measures),
    ) ?? NOTHING;

  // Narrowed, everything below is of the tasks that are left: the period before as well.
  const { keeps, said } = narrowedBy(url, [...numbers.values()]);
  const known = new Map(
    unreadable !== undefined
      ? []
      : measures.map(({ id }) => [
          id,
          withEnded(stored.values.get(id) ?? [], numbers.values()).filter(
            ({ task }) => keeps(numbers.get(task)),
          ),
        ]),
  );
  const entriesOf = (id: string) => known.get(id) ?? [];

  const now = ctx.now();
  const range = rangeOf(kind, now, ctx.offsetMinutes());
  const over = measureSpan([...known.values()], range);
  const asked: Asked = {
    range,
    previous: previousRangeOf(kind, now, ctx.offsetMinutes()),
    split,
    over,
    keyOf: ({ task }) => splitKey(numbers.get(task), split),
  };
  const behind = behindOf(url, measures, entriesOf, asked, names);
  return pluginMeasuresAnswer.parse({
    version: PLUGIN_MEASURES_VERSION,
    now: ctx.nowIso(),
    factory,
    plugin,
    group,
    range: rangeViewOf(kind, range),
    split,
    ...said,
    step: over.step,
    state: stored.state,
    ...(stored.at !== undefined && { at: stored.at }),
    ...(unreadable !== undefined && { unreadable }),
    measures: measures.map((one) => measureView(one, entriesOf(one.id), asked)),
    ...(behind !== undefined && { behind }),
  } satisfies PluginMeasuresResponse);
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/plugin-measures$/,
    handle: ({ ctx, url }) => pluginMeasures(ctx, url),
  },
];
