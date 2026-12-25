/**
 * `GET /api/numbers`: what finished in a time range, what it cost, what needed a person, how long
 * it took, what had to be done again and how often the factory needed a hand, by day as well —
 * over one factory or all of them together.
 *
 * Every number comes from `src/numbers/report.ts`; this route only chooses the range, the scope
 * and the split, and sends the definitions along so the page words none of its own.
 *
 *   ?range=today|7d|30d|90d|all   (default 7d)
 *   ?factory=<id>             (default: every registered factory together)
 *   ?split=none|worker|model|adapter   (default none; `worker` adds what each worker's own turns were)
 *   ?worker=<name>            (default: the tasks of every worker)
 *   ?automation=<name>        (default: every task, however it was started)
 */
import {
  finishedCount,
  highRiskOf,
  inRange,
  isRangeKind,
  isSplitKind,
  NUMBER_DEFINITIONS,
  numbersReport,
  previousRangeOf,
  rangeOf,
  RANGE_KINDS,
  RANGE_LABEL,
  terminalAt,
  workerTurns,
  type HighRisk,
  type RangeKind,
  type SplitKind,
  type TaskNumbers,
  type TaskSpend,
  type TimeRange,
} from "../../../numbers/index.js";
import type { NumbersResponse } from "../api-types.js";
import type { UiContext } from "../context.js";
import { HttpError } from "../http.js";
import type { Route } from "../routes.js";

export function rangeParam(url: URL): RangeKind {
  const raw = url.searchParams.get("range");
  if (raw === null || raw === "") return "7d";
  if (!isRangeKind(raw))
    throw new HttpError(400, `unknown range ${JSON.stringify(raw)}`);
  return raw;
}

export function splitParam(url: URL): SplitKind {
  const raw = url.searchParams.get("split");
  if (raw === null || raw === "") return "none";
  if (!isSplitKind(raw))
    throw new HttpError(400, `unknown split ${JSON.stringify(raw)}`);
  return raw;
}

/**
 * The next wider range that has a task in it, so a range with nothing in it can offer one instead
 * of only saying that it is empty. Ranges are offered narrowest first, so every kind after this
 * one is wider.
 */
function widerRange(
  kind: RangeKind,
  tasks: readonly TaskNumbers[],
  now: number,
  offsetMinutes: number,
): { kind: RangeKind; label: string; tasks: number } | undefined {
  const ends = tasks
    .map(terminalAt)
    .filter((end): end is number => end !== undefined);
  for (const wider of RANGE_KINDS.slice(RANGE_KINDS.indexOf(kind) + 1)) {
    const range = rangeOf(wider, now, offsetMinutes);
    const n = ends.filter((end) => inRange(end, range)).length;
    if (n > 0) return { kind: wider, label: RANGE_LABEL[wider], tasks: n };
  }
  return undefined;
}

/** When the first and the last task of this scope finished, whatever the range. */
function finishedSpan(
  tasks: readonly TaskNumbers[],
): { first: string; last: string } | undefined {
  const ends = tasks
    .map(terminalAt)
    .filter((end): end is number => end !== undefined);
  if (ends.length === 0) return undefined;
  return {
    first: new Date(Math.min(...ends)).toISOString(),
    last: new Date(Math.max(...ends)).toISOString(),
  };
}

/** The factory the numbers are scoped to, or null for every factory; 404 when it is not registered. */
export function factoryParam(ctx: UiContext, url: URL): string | null {
  // An empty `factory` means every factory, as an empty `range` means the default range.
  const factoryId =
    url.searchParams.get("factory") === ""
      ? null
      : url.searchParams.get("factory");
  // A factory registered but never run has no store yet: its numbers are empty, not an error.
  if (
    factoryId !== null &&
    !ctx.home.registered().some((e) => e.id === factoryId)
  )
    throw new HttpError(404, "no such factory");
  return factoryId;
}

/** What the tasks of the scope can be narrowed by. */
const NARROWED_BY = ["worker", "automation"] as const;
type NarrowedBy = (typeof NARROWED_BY)[number];

/** Which of the tasks were asked for, and what the scope could be narrowed to. */
interface Narrowed {
  readonly keeps: (task: TaskNumbers | undefined) => boolean;
  /** The part of the answer that says so: the choices, and those that were made. */
  readonly said: {
    readonly workers: string[];
    readonly automations: string[];
    readonly worker?: string;
    readonly automation?: string;
  };
}

/**
 * One rule for every route the Metrics page reads: `?worker=` keeps the tasks whose last stage
 * turn that worker ran, `?automation=` those that automation started, and both keep those that are
 * both. The names are of the whole scope, whatever the range and the filters.
 */
export function narrowedBy(url: URL, scope: readonly TaskNumbers[]): Narrowed {
  const asked = NARROWED_BY.flatMap((by): [NarrowedBy, string][] => {
    const name = url.searchParams.get(by) ?? "";
    return name === "" ? [] : [[by, name]];
  });
  const namesOf = (by: NarrowedBy): string[] => [
    ...new Set(
      scope.flatMap(({ [by]: name }) => (name === undefined ? [] : [name])),
    ),
  ];
  return {
    keeps: (task) => asked.every(([by, name]) => task?.[by] === name),
    said: {
      workers: namesOf("worker").toSorted(),
      automations: namesOf("automation").toSorted(),
      ...Object.fromEntries(asked),
    },
  };
}

export function rangeViewOf(
  kind: RangeKind,
  range: { from: number; to: number },
): NumbersResponse["range"] {
  const rangeView: NumbersResponse["range"] = {
    kind,
    label: RANGE_LABEL[kind],
    from: new Date(range.from).toISOString(),
    to: new Date(range.to - 1).toISOString(),
  };
  // `all` starts at the epoch, which is no date a reader should be shown.
  if (kind === "all") rangeView.allTime = true;
  return rangeView;
}

/** The period before, for the comparison beside each number: one more pass over what is folded. */
function previousOf(
  tasks: TaskNumbers[],
  kind: RangeKind,
  now: number,
  offsetMinutes: number,
): NumbersResponse["previous"] {
  const before = previousRangeOf(kind, now, offsetMinutes);
  if (before === undefined) return undefined;
  const previous = numbersReport(tasks, { range: before });
  return {
    from: new Date(before.from).toISOString(),
    to: new Date(before.to - 1).toISOString(),
    tasks: previous.tasks,
    total: previous.total,
    denials: previous.denials,
    days: previous.days,
  };
}

/** The tasks of the factory asked for, or of every factory. */
function scopeOf(ctx: UiContext, factoryId: string | null): TaskNumbers[] {
  const scope: TaskNumbers[] = [];
  for (const entry of ctx.home.factories()) {
    if (factoryId !== null && entry.id !== factoryId) continue;
    for (const task of ctx.numbers(entry).tasks.values()) scope.push(task);
  }
  return scope;
}

/**
 * The turns of the scope's tasks, from the index the spend is read from. The first request that
 * asks for them reads the whole log, with other requests answered in between.
 */
async function turnsOfScope(
  ctx: UiContext,
  factoryId: string | null,
  keeps: Narrowed["keeps"],
): Promise<TaskSpend[]> {
  const scope: TaskSpend[] = [];
  for (const entry of ctx.home.factories()) {
    if (factoryId !== null && entry.id !== factoryId) continue;
    const { tasks } = await ctx.spendInSlices(entry);
    const known = ctx.numbers(entry).tasks;
    for (const task of tasks.values())
      if (keeps(known.get(task.taskId))) scope.push(task);
  }
  return scope;
}

/** The factory's reviews at high risk, of the tasks that are kept; none where no log can be read. */
function highRiskIn(
  ctx: UiContext,
  factoryId: string,
  range: TimeRange,
  keeps: Narrowed["keeps"],
): HighRisk {
  const entry = ctx.home.factories().find(({ id }) => id === factoryId);
  if (entry === undefined) return highRiskOf([], range);
  const known = ctx.numbers(entry).tasks;
  const reviewed = [...ctx.reviews(entry).tasks.values()];
  return highRiskOf(
    reviewed.filter(({ taskId }) => keeps(known.get(taskId))),
    range,
  );
}

async function numbers(ctx: UiContext, url: URL): Promise<NumbersResponse> {
  const kind = rangeParam(url);
  const split = splitParam(url);
  const factoryId = factoryParam(ctx, url);
  const now = ctx.now();
  const range = rangeOf(kind, now, ctx.offsetMinutes());

  const scope = scopeOf(ctx, factoryId);
  // Narrowed, everything below is of the tasks that are left: the period before as well.
  const { keeps, said } = narrowedBy(url, scope);
  const tasks = scope.filter(keeps);
  const report = numbersReport(tasks, { range, split });

  const response: NumbersResponse = {
    now: ctx.nowIso(),
    range: rangeViewOf(kind, range),
    split,
    // Every **registered** factory, readable or not, so the scope control offers all of them.
    factories: ctx.home.registered().map((e) => ({ id: e.id, name: e.name })),
    tasks: report.tasks,
    finishedEver: finishedCount(tasks),
    total: report.total,
    groups: report.groups,
    denials: report.denials,
    days: report.days,
    definitions: { ...NUMBER_DEFINITIONS },
    ...said,
  };
  if (split === "worker")
    response.workerTurns = workerTurns(
      await turnsOfScope(ctx, factoryId, keeps),
      range,
    );
  const previous = previousOf(tasks, kind, now, ctx.offsetMinutes());
  if (previous !== undefined) response.previous = previous;
  const span = finishedSpan(tasks);
  if (span !== undefined) response.finished = span;
  if (report.tasks === 0) {
    const wider = widerRange(kind, tasks, now, ctx.offsetMinutes());
    if (wider !== undefined) response.wider = wider;
  }
  if (factoryId !== null) {
    response.factory = factoryId;
    response.highRisk = highRiskIn(ctx, factoryId, range, keeps);
    // A factory whose store cannot be read has no numbers for a reason the page must say, rather
    // than an empty range. A factory with no store *yet* (`missing`) is simply one nothing has
    // run in, which the empty range already says in the right words.
    const problem = ctx.home
      .problems()
      .find(({ entry }) => entry.id === factoryId)?.problem;
    if (problem !== undefined && problem.kind !== "missing")
      response.unreadable = { kind: problem.kind, message: problem.message };
  }
  return response;
}

export const routes: Route[] = [
  { pattern: /^\/api\/numbers$/, handle: ({ ctx, url }) => numbers(ctx, url) },
];
