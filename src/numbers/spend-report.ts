/**
 * The spend report: what the turns of a range cost, by week and by model, with the scorers' turns
 * apart; and what a completed task and a merged pull request cost, over the tasks that finished in
 * the range. Pure functions of what `spend.ts` folded and of when each task ended.
 *
 * Two rules place a number in a range, and each number's definition says which (`SPEND_DEFINITIONS`):
 * spend is counted by the time a **turn** returned, whatever became of its task; a cost for each
 * task or merge is counted by the time the **task** ended, over every turn the task ever had.
 */
import { agentTimeOf, type AgentTime } from "../model/agent-time.js";
import { addTurnCost, emptyCost, mergeCost, type CostSum } from "./cost.js";
import { reworkCount } from "./facts.js";
import { inRange, startOfDay, type TimeRange } from "./range.js";
import type { TaskSpend, TurnSpend } from "./spend.js";

const DAY = 86_400_000;
const WEEK = 7 * DAY;
/** How many of the most expensive tasks are listed. */
const EXPENSIVE_TASKS = 5;

/** A task as the report takes it: what was folded of its spend, and how and when it ended. */
export interface SpendTask {
  spend: TaskSpend;
  /** `completed`, `failed` or `cancelled`, with the time of that event; absent while it runs. */
  ended?: { status: string; at: number };
  /** Highest visit number per stage. Rework is not read from it but from `spend.sendBacks`. */
  visits: Record<string, number>;
}

/** Some tasks, what all their turns reported, and that for each of them. */
export interface TasksCost {
  tasks: string[];
  cost: CostSum;
  /** `cost.usd` divided by the number of tasks; null without a task or without a reported cost. */
  each: number | null;
}

interface MergedCost extends TasksCost {
  /** 1,000 divided by `each`; null where `each` is, or is zero. */
  perThousand: number | null;
  /** The time of the tasks' turns that recorded one, in ms; null when none did. */
  agentMs: number | null;
  agentMsEach: number | null;
}

/** The numbers of one period: the range, or the period before it. */
interface SpendPeriod {
  /** Every turn that returned in the period. */
  spend: CostSum;
  /** The judge turns among them, and the tasks they judged. */
  scorers: { cost: CostSum; tasks: string[] };
  /** Calendar days of the period. */
  days: number;
  /** `spend.usd` divided by `days`. */
  dailyUsd: number | null;
  completed: TasksCost;
  merged: MergedCost;
  /**
   * The turns of `spend` that were recorded with the whole total of their session and count with
   * their own share, and how much lower `spend.usd` is for it. Absent when there is none.
   */
  ownShares?: { turns: number; lessUsd: number };
}

export interface SpendWeek {
  /** The Monday the week starts on, in ms. */
  from: number;
  /** The turns that returned in the week, inside the range. */
  spend: CostSum;
  /** The merged tasks that ended in the week, inside the range. */
  merged: TasksCost;
  /** The week holding `now`: it is still running. */
  current: boolean;
}

interface ExpensiveTask {
  taskId: string;
  title?: string;
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  ticket?: string;
  status: string;
  pullRequest?: { number: number; url?: string };
  merged: boolean;
  /** The model that reported the most of the task's cost, and how many models its turns name. */
  model?: string;
  models: number;
  cost: CostSum;
}

/** The time of the turns `spend` counts. The tasks completed beside it are `completed.tasks`. */
interface RangeAgentTime extends AgentTime {
  /** Calendar days of the range on which a turn returned. */
  days: number;
  /** By the stage each turn was for; `null` for turns that name none. Most time first. */
  byStage: (AgentTime & { stage: string | null })[];
}

export interface SpendReport extends SpendPeriod {
  previous?: SpendPeriod;
  agentTime: RangeAgentTime;
  weeks: SpendWeek[];
  /** By the model of each turn (`TurnSpend.model`); `null` for turns that name none. Most first. */
  byModel: { model: string | null; cost: CostSum }[];
  /** `rounds`: how often the finished tasks were sent back. `tasks`: those sent back at all. */
  rework: { rounds: number; tasks: string[]; cost: CostSum };
  /** By the automation that started the task; `null` for a task somebody started. */
  byAutomation: { automation: string | null; merged: TasksCost }[];
  byWorker: {
    worker: string;
    tasks: string[];
    cost: CostSum;
    each: number | null;
  }[];
  expensive: ExpensiveTask[];
}

export interface SpendOptions {
  range: TimeRange;
  /** The period before, for the comparison; absent for all time. */
  previous?: TimeRange;
  now: number;
  offsetMinutes: number;
}

const round = (n: number) => Math.round(n * 1e6) / 1e6;

export const divided = (sum: number | null, by: number): number | null =>
  sum === null || by === 0 ? null : round(sum / by);

export const costOfTurns = (turns: readonly TurnSpend[]): CostSum => {
  const sum = emptyCost();
  for (const turn of turns) addTurnCost(sum, turn.usage);
  return sum;
};

/** What counting turns with their own share took off the sum; no field when no turn needed it. */
function ownSharesOf(
  turns: readonly TurnSpend[],
): Pick<SpendPeriod, "ownShares"> {
  const over = turns.flatMap(({ overUsd }) =>
    overUsd === undefined ? [] : [overUsd],
  );
  if (over.length === 0) return {};
  const lessUsd = round(over.reduce((a, b) => a + b, 0));
  return { ownShares: { turns: over.length, lessUsd } };
}

/** Whether a sum holds any amount, reported or estimated. */
const hasAmount = (cost: CostSum) =>
  cost.usd !== null || cost.estimatedUsd !== null;

/** The sum of each task's turns, with how many it is of: a turn that was folded never changes its cost. */
const taskCosts = new WeakMap<TaskSpend, { turns: number; cost: CostSum }>();

/** What every turn of a task reported. Kept, so asking again adds up only a task that had a turn since. */
function costOfTask(spend: TaskSpend): Readonly<CostSum> {
  const { turns } = spend;
  const kept = taskCosts.get(spend);
  if (kept?.turns === turns.length) return kept.cost;
  const cost = costOfTurns(turns);
  taskCosts.set(spend, { turns: turns.length, cost });
  return cost;
}

export function tasksCost(tasks: readonly SpendTask[]): TasksCost {
  const cost = emptyCost();
  for (const { spend } of tasks) mergeCost(cost, costOfTask(spend));
  return {
    tasks: tasks.map((task) => task.spend.taskId),
    cost,
    each: divided(cost.usd, tasks.length),
  };
}

function mergedCost(tasks: readonly SpendTask[]): MergedCost {
  const base = tasksCost(tasks);
  const timed = tasks
    .flatMap((task) => task.spend.turns)
    .flatMap(({ durationMs }) =>
      durationMs === undefined ? [] : [durationMs],
    );
  const agentMs = timed.length === 0 ? null : timed.reduce((a, b) => a + b, 0);
  return {
    ...base,
    perThousand:
      base.each === null || base.each === 0 ? null : round(1000 / base.each),
    agentMs,
    agentMsEach: agentMs === null ? null : divided(agentMs, tasks.length),
  };
}

const endedIn = (tasks: readonly SpendTask[], range: TimeRange) =>
  tasks.filter(({ ended }) => ended !== undefined && inRange(ended.at, range));

export const isMerged = (task: SpendTask) =>
  task.ended?.status === "completed" && task.spend.merged !== undefined;

export const turnsIn = (
  tasks: readonly Pick<SpendTask, "spend">[],
  range: TimeRange,
) =>
  tasks.flatMap((task) =>
    task.spend.turns
      .filter(({ at }) => inRange(at, range))
      .map((turn) => ({ turn, taskId: task.spend.taskId })),
  );

/** The calendar days a range covers; for all time, from the day of the first turn. */
function daysOf(
  range: TimeRange,
  tasks: readonly SpendTask[],
  offsetMinutes: number,
): number {
  let from = range.from;
  if (from === 0) {
    const first = Math.min(
      ...tasks.flatMap((task) => task.spend.turns.map(({ at }) => at)),
    );
    if (!Number.isFinite(first)) return 0;
    from = first;
  }
  const last = startOfDay(range.to - 1, offsetMinutes);
  return Math.round((last - startOfDay(from, offsetMinutes)) / DAY) + 1;
}

function periodOf(
  tasks: readonly SpendTask[],
  range: TimeRange,
  offsetMinutes: number,
): SpendPeriod {
  const turns = turnsIn(tasks, range);
  const judged = turns.filter(({ turn }) => turn.kind === "judge");
  const spend = costOfTurns(turns.map(({ turn }) => turn));
  const ended = endedIn(tasks, range);
  const days = daysOf(range, tasks, offsetMinutes);
  return {
    spend,
    scorers: {
      cost: costOfTurns(judged.map(({ turn }) => turn)),
      tasks: [...new Set(judged.map(({ taskId }) => taskId))].toSorted(),
    },
    days,
    dailyUsd: divided(spend.usd, days),
    completed: tasksCost(
      ended.filter((task) => task.ended?.status === "completed"),
    ),
    merged: mergedCost(ended.filter(isMerged)),
    ...ownSharesOf(turns.map(({ turn }) => turn)),
  };
}

/** The Monday of the week holding `at`, in a zone `offsetMinutes` east of UTC. */
export function startOfWeek(at: number, offsetMinutes: number): number {
  const day = startOfDay(at, offsetMinutes);
  // Day 0 of the epoch was a Thursday: three days after a Monday.
  const sinceMonday =
    (((Math.floor((day + offsetMinutes * 60_000) / DAY) + 3) % 7) + 7) % 7;
  return day - sinceMonday * DAY;
}

function weeksOf(
  tasks: readonly SpendTask[],
  options: SpendOptions,
): SpendWeek[] {
  const { range, now, offsetMinutes } = options;
  const turns = turnsIn(tasks, range).map(({ turn }) => turn);
  const merged = endedIn(tasks, range).filter(isMerged);
  const times = [
    ...turns.map(({ at }) => at),
    ...merged.flatMap(({ ended }) => (ended === undefined ? [] : [ended.at])),
  ];
  const first = range.from === 0 ? Math.min(...times) : range.from;
  if (!Number.isFinite(first)) return [];
  const weeks: SpendWeek[] = [];
  const last = startOfWeek(now, offsetMinutes);
  for (
    let from = startOfWeek(first, offsetMinutes);
    from <= last;
    from += WEEK
  ) {
    const week = { from, to: from + WEEK };
    weeks.push({
      from,
      spend: costOfTurns(turns.filter(({ at }) => inRange(at, week))),
      merged: tasksCost(
        merged.filter(
          ({ ended }) => ended !== undefined && inRange(ended.at, week),
        ),
      ),
      current: from === last,
    });
  }
  return weeks;
}

/** Sums by a key, most first; a key of `null` stands for turns or tasks that name none. */
export function groupedBy<T, K extends string | null>(
  items: readonly T[],
  keyOf: (item: T) => K,
): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) {
    const key = keyOf(item);
    const group = groups.get(key);
    if (group === undefined) groups.set(key, [item]);
    else group.push(item);
  }
  return groups;
}

/** Most first: by what was reported, then by what was estimated, then by name. */
const byAmount = <T extends { cost: CostSum }>(
  a: readonly [string | null, T],
  b: readonly [string | null, T],
) =>
  (b[1].cost.usd ?? -1) - (a[1].cost.usd ?? -1) ||
  (b[1].cost.estimatedUsd ?? -1) - (a[1].cost.estimatedUsd ?? -1) ||
  (a[0] ?? "").localeCompare(b[0] ?? "");

function modelsOf(turns: readonly TurnSpend[]): SpendReport["byModel"] {
  const groups = groupedBy(turns, ({ model }) => model ?? null);
  return [...groups]
    .map(([model, of]) => [model, { cost: costOfTurns(of) }] as const)
    .toSorted(byAmount)
    .map(([model, { cost }]) => ({ model, cost }));
}

function agentTimeIn(
  turns: readonly TurnSpend[],
  offsetMinutes: number,
): RangeAgentTime {
  const groups = groupedBy(turns, ({ stage }) => stage ?? null);
  return {
    ...agentTimeOf(turns),
    days: new Set(turns.map(({ at }) => startOfDay(at, offsetMinutes))).size,
    byStage: [...groups]
      .map(([stage, of]) => ({ stage, ...agentTimeOf(of) }))
      .toSorted(
        (a, b) =>
          (b.ms ?? -1) - (a.ms ?? -1) ||
          (a.stage ?? "").localeCompare(b.stage ?? ""),
      ),
  };
}

function reworkOf(ended: readonly SpendTask[]): SpendReport["rework"] {
  const again = ended.filter((task) => reworkCount(task.spend) > 0);
  return {
    rounds: ended.reduce((sum, task) => sum + reworkCount(task.spend), 0),
    tasks: again.map((task) => task.spend.taskId),
    cost: costOfTurns(
      again.flatMap((task) =>
        task.spend.turns.filter(
          ({ kind, visit }) => kind === "stage" && (visit ?? 1) > 1,
        ),
      ),
    ),
  };
}

function automationsOf(merged: readonly SpendTask[]) {
  const groups = groupedBy(merged, (task) => task.spend.automation ?? null);
  return [...groups]
    .map(([automation, of]) => [automation, tasksCost(of)] as const)
    .toSorted(byAmount)
    .map(([automation, cost]) => ({ automation, merged: cost }));
}

function workersOf(
  ended: readonly SpendTask[],
  merged: readonly SpendTask[],
): SpendReport["byWorker"] {
  const turns = merged.flatMap((task) => task.spend.turns);
  const groups = groupedBy(
    turns.filter(({ worker }) => worker !== undefined),
    ({ worker }) => worker ?? "",
  );
  return [...groups]
    .map(([worker, of]) => [worker, { cost: costOfTurns(of) }] as const)
    .toSorted(byAmount)
    .map(([worker, { cost }]) => ({
      worker,
      tasks: ended
        .filter((task) =>
          task.spend.turns.some((turn) => turn.worker === worker),
        )
        .map((task) => task.spend.taskId),
      cost,
      each: divided(cost.usd, merged.length),
    }));
}

function expensiveOf(task: SpendTask, cost: CostSum): ExpensiveTask {
  const { spend } = task;
  const models = modelsOf(spend.turns).filter(({ model }) => model !== null);
  const row: ExpensiveTask = {
    taskId: spend.taskId,
    status: task.ended?.status ?? "",
    merged: isMerged(task),
    models: models.length,
    cost,
  };
  for (const key of ["title", "name", "ticket"] as const)
    if (spend[key] !== undefined) row[key] = spend[key];
  if (spend.standIn === true) row.standIn = true;
  if (spend.pullRequest !== undefined) row.pullRequest = spend.pullRequest;
  const top = models[0]?.model;
  if (top !== undefined && top !== null) row.model = top;
  return row;
}

function mostExpensive(ended: readonly SpendTask[]): ExpensiveTask[] {
  return ended
    .map(
      (task) =>
        [
          task.spend.taskId,
          { task, cost: costOfTurns(task.spend.turns) },
        ] as const,
    )
    .filter(([, { cost }]) => hasAmount(cost))
    .toSorted(byAmount)
    .slice(0, EXPENSIVE_TASKS)
    .map(([, { task, cost }]) => expensiveOf(task, cost));
}

/** The spend report over `tasks`, which the caller has narrowed to a factory and a worker. */
export function spendReport(
  tasks: readonly SpendTask[],
  options: SpendOptions,
): SpendReport {
  const { range, offsetMinutes } = options;
  const sorted = tasks.toSorted((a, b) =>
    a.spend.taskId.localeCompare(b.spend.taskId),
  );
  const ended = endedIn(sorted, range);
  const merged = ended.filter(isMerged);
  const turns = turnsIn(sorted, range).map(({ turn }) => turn);
  const report: SpendReport = {
    ...periodOf(sorted, range, offsetMinutes),
    weeks: weeksOf(sorted, options),
    agentTime: agentTimeIn(turns, offsetMinutes),
    byModel: modelsOf(turns),
    rework: reworkOf(ended),
    byAutomation: automationsOf(merged),
    byWorker: workersOf(ended, merged),
    expensive: mostExpensive(ended),
  };
  if (options.previous !== undefined)
    report.previous = periodOf(sorted, options.previous, offsetMinutes);
  return report;
}
