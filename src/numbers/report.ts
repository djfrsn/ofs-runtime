/**
 * The numbers of the control room's Numbers view (docs/ui.md, "Numbers"): what finished, what it
 * cost, what needed a person, how long it took, what had to be done again, and which commands an
 * agent was refused — over the tasks that finished in a time range, optionally split by worker,
 * model or adapter.
 *
 * Two pure steps, so a reader folds the log once and asks many questions of it:
 *
 * 1. `foldTaskNumbers` folds one event into one task's `TaskNumbers` (events in log order).
 * 2. `numbersReport` aggregates those facts over a range and a split.
 *
 * Nothing here reads a store, a file or a clock, and every number of the view comes from here:
 * the page computes none of its own. Each number's definition is in `NUMBER_DEFINITIONS`, which
 * the server sends with the numbers and docs/ui.md repeats word for word.
 *
 * A task counts in a range by the time of its **last terminal event**: the event that set its
 * final status (`completed`, `failed` or `cancelled`). A task that failed and was retried counts
 * by whatever finished it in the end, and a task still running counts in no range at all.
 */
import { deniedRequestClass } from "../model/commands.js";
import { addTurnCost, emptyCost, mergeCost, type CostSum } from "./cost.js";
import {
  isTerminalStatus,
  type NumbersEvent,
  type TaskStatusName,
  type TerminalStatus,
} from "./facts.js";
import { isPersonAction } from "./gates.js";
import { inRange, type TimeRange } from "./range.js";
import { median, percentile } from "./stats.js";

// ---------------------------------------------------------------------------
// One task
// ---------------------------------------------------------------------------

/** Event types `foldTaskNumbers` reads. Readers may fetch only these. */
export const REPORT_EVENT_TYPES: readonly string[] = [
  "task.created",
  "step.committed",
  "task.cancelled",
  "task.retried",
  "visit.counted",
  "turn.completed",
  "gate.opened",
  "gate.answered",
  "edge.chosen",
  "check.ran",
  "output.rejected",
  "permission.decided",
];

/** How many example requests a denial group keeps, and how long each one may be. */
export const DENIAL_EXAMPLES = 3;
export const DENIAL_EXAMPLE_CHARS = 300;

/** Refused requests of one class: how many, and up to `DENIAL_EXAMPLES` of them as they were asked. */
export interface DenialGroup {
  count: number;
  /** The request as the log holds it (a command line, or a tool call's title), each cut at `DENIAL_EXAMPLE_CHARS`. */
  examples: string[];
}

/** Everything the report needs of one task, folded from its events. */
export interface TaskNumbers {
  taskId: string;
  /** Time of `task.created`. */
  createdAt?: string;
  /** Latest status in the log. */
  status?: TaskStatusName;
  /** Time of the event that set the current status; for a finished task, its last terminal event. */
  statusSince?: string;
  /** Cost over every agent turn of the task (judge turns included). */
  cost: CostSum;
  /** Highest visit number per stage. */
  visits: Record<string, number>;
  /** Gate answers, by whether a person gave them and whether the worker asked for the gate. */
  gateAnswers: {
    total: number;
    person: number;
    nonInteractive: number;
    requested: number;
  };
  /** Edges that followed a gate answer back to a stage already visited. */
  kickbacks: number;
  retries: number;
  cancels: number;
  /** `output.rejected` events: a stage result the runtime sent back. */
  rejectedOutputs: number;
  /** Checks that did not pass, by check name. */
  failedChecks: Record<string, number>;
  /**
   * Tool requests refused, by the **class** of the request (`model/commands.ts`, the rule the
   * improvement report groups by): the first simple command of the line, or the tool and whether
   * its target was inside the task's workspace. Each group keeps a few requests as they were
   * asked, as examples.
   */
  denials: Record<string, DenialGroup>;
  /** Worker, adapter and model of the task's last stage turn; absent when the log records none. */
  worker?: string;
  adapter?: string;
  model?: string;
  /** How each gate of the task opened, by gate id: `completion` or `requested`. */
  gateModes: Record<string, string>;
}

export function emptyTaskNumbers(taskId: string): TaskNumbers {
  return {
    taskId,
    cost: emptyCost(),
    visits: {},
    gateAnswers: { total: 0, person: 0, nonInteractive: 0, requested: 0 },
    kickbacks: 0,
    retries: 0,
    cancels: 0,
    rejectedOutputs: 0,
    failedChecks: {},
    denials: {},
    gateModes: {},
  };
}

function field(payload: unknown, key: string): unknown {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)[key]
    : undefined;
}

function text(payload: unknown, key: string): string | undefined {
  const value = field(payload, key);
  return typeof value === "string" && value !== "" ? value : undefined;
}

function bump(counts: Record<string, number>, key: string): void {
  counts[key] = (counts[key] ?? 0) + 1;
}

/**
 * Takes the worker, the adapter and the model of one stage turn, all three together: a field the
 * turn does not record is cleared, so the task is grouped under `not recorded` for that split
 * rather than under what some earlier turn happened to say.
 */
function setStageWho(t: TaskNumbers, event: NumbersEvent): void {
  for (const key of ["worker", "adapter", "model"] as const) {
    const value = event[key];
    if (value === undefined || value === "") delete t[key];
    else t[key] = value;
  }
}

function setStatus(t: TaskNumbers, status: TaskStatusName, time: string): void {
  if (t.status === status) return;
  t.status = status;
  t.statusSince = time;
}

/**
 * What a reader can tell the fold about the task that the events themselves do not say.
 * `workspaceOf` gives every spelling of a task's workspace folder, so a refused tool call is
 * grouped by whether it aimed **inside** that folder or outside it. Without it the fold falls
 * back to reading `…/workspaces/<task-id>/…` out of the path, which a workspace reached through a
 * link, or a path of that shape somewhere else, would get wrong. The improvement report is given
 * the same function, so both group one request the same way (decision 190).
 */
export interface NumbersOptions {
  workspaceOf?: (taskId: string) => readonly string[];
}

/** Folds one event into `t` (mutates and returns it). Events must come in log order. */
export function foldTaskNumbers(
  t: TaskNumbers,
  event: NumbersEvent,
  options: NumbersOptions = {},
): TaskNumbers {
  switch (event.type) {
    case "task.created":
      t.createdAt = event.time;
      setStatus(t, "queued", event.time);
      break;
    case "step.committed": {
      const status = field(event.payload, "status");
      if (
        typeof status === "string" &&
        (
          [
            "queued",
            "running",
            "waiting_gate",
            "completed",
            "failed",
            "cancelled",
          ] as string[]
        ).includes(status)
      ) {
        setStatus(t, status as TaskStatusName, event.time);
      }
      break;
    }
    case "task.cancelled":
      t.cancels += 1;
      setStatus(t, "cancelled", event.time);
      break;
    case "task.retried":
      t.retries += 1;
      setStatus(t, "queued", event.time);
      break;
    case "visit.counted": {
      const visit = field(event.payload, "visit");
      if (event.stage !== undefined && typeof visit === "number")
        t.visits[event.stage] = Math.max(t.visits[event.stage] ?? 0, visit);
      break;
    }
    case "turn.completed":
      addTurnCost(t.cost, field(event.payload, "usage"));
      // The split follows the stage turns only: a judge's turn is written after the task
      // finished and says nothing about who did the work. All three fields come from that one
      // turn: a field it does not record is not recorded, not whatever an earlier turn said.
      if (field(event.payload, "kind") === "stage") setStageWho(t, event);
      break;
    case "gate.opened": {
      const gateId = text(event.payload, "gateId");
      const mode = text(event.payload, "mode");
      if (gateId !== undefined && mode !== undefined)
        t.gateModes[gateId] = mode;
      break;
    }
    case "gate.answered": {
      t.gateAnswers.total += 1;
      const payload =
        typeof event.payload === "object" && event.payload !== null
          ? (event.payload as Record<string, unknown>)
          : {};
      if (isPersonAction(payload)) t.gateAnswers.person += 1;
      else t.gateAnswers.nonInteractive += 1;
      const gateId = text(payload, "gateId");
      if (gateId !== undefined && t.gateModes[gateId] === "requested")
        t.gateAnswers.requested += 1;
      break;
    }
    case "edge.chosen":
      if (field(event.payload, "kickback") === true) t.kickbacks += 1;
      break;
    case "check.ran":
      if (field(event.payload, "passed") === false)
        bump(t.failedChecks, text(event.payload, "name") ?? "unnamed check");
      break;
    case "output.rejected":
      t.rejectedOutputs += 1;
      break;
    case "permission.decided": {
      if (field(event.payload, "decision") !== "denied") break;
      const command = text(event.payload, "command");
      const tool = text(event.payload, "tool");
      const toolKind = text(event.payload, "toolKind");
      // One rule for the whole runtime: the class of the command, or the tool and where it aimed.
      // The workspace roots are the reader's to supply; the events do not carry them.
      const key = deniedRequestClass({
        ...(command !== undefined ? { command } : {}),
        ...(tool !== undefined ? { tool } : {}),
        ...(toolKind !== undefined ? { toolKind } : {}),
        taskId: t.taskId,
        ...(options.workspaceOf !== undefined
          ? { workspaceRoots: options.workspaceOf(t.taskId) }
          : {}),
      });
      const group = (t.denials[key] ??= { count: 0, examples: [] });
      group.count += 1;
      const asked = command ?? tool;
      if (asked !== undefined && group.examples.length < DENIAL_EXAMPLES)
        group.examples.push(asked.slice(0, DENIAL_EXAMPLE_CHARS));
      break;
    }
    default:
      break;
  }
  return t;
}

/** The numbers of one task from its events. */
export function taskNumbers(
  taskId: string,
  events: readonly NumbersEvent[],
  options: NumbersOptions = {},
): TaskNumbers {
  const t = emptyTaskNumbers(taskId);
  for (const event of events) foldTaskNumbers(t, event, options);
  return t;
}

/**
 * How many of `tasks` have finished, whatever the range: the number an empty range reports, so a
 * reader knows whether to widen it or to run something.
 */
export function finishedCount(tasks: Iterable<TaskNumbers>): number {
  let n = 0;
  for (const t of tasks) if (terminalAt(t) !== undefined) n += 1;
  return n;
}

/** When the task finished, in ms, or undefined when it has not: the time of its last terminal event. */
export function terminalAt(t: TaskNumbers): number | undefined {
  if (!isTerminalStatus(t.status) || t.statusSince === undefined)
    return undefined;
  const ms = Date.parse(t.statusSince);
  return Number.isNaN(ms) ? undefined : ms;
}

// ---------------------------------------------------------------------------
// The report
// ---------------------------------------------------------------------------

/** What the numbers of 4 to 9 may be split by. */
export const SPLIT_KINDS = ["none", "worker", "model", "adapter"] as const;
export type SplitKind = (typeof SPLIT_KINDS)[number];

/** The group of a task whose log does not say which worker, model or adapter ran it. */
export const NOT_RECORDED = "not recorded";

export function isSplitKind(value: string): value is SplitKind {
  return (SPLIT_KINDS as readonly string[]).includes(value);
}

/** One number and the tasks behind it. `value` is null when the log reported none (never 0). */
export interface Measure {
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
export interface NamedMeasure extends Measure {
  name: string;
}

/** Refused requests of one class, with examples of what was actually asked. */
export interface DenialMeasure extends NamedMeasure {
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
  cancelled: Measure;
  cost: {
    sum: Measure;
    median: Measure;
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
  return { value, tasks: [...tasks].sort() };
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

/** Tasks with a count above zero in `pick`, and the total of those counts. */
function totalOf(
  tasks: readonly TaskNumbers[],
  pick: (t: TaskNumbers) => number,
): { count: number; tasks: string[] } {
  let count = 0;
  const ids: string[] = [];
  for (const t of tasks) {
    const n = pick(t);
    if (n <= 0) continue;
    count += n;
    ids.push(t.taskId);
  }
  return { count, tasks: ids.sort() };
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
        tasks: [...entry.tasks].sort(),
      }),
    )
    .sort(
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
        tasks: [...entry.tasks].sort(),
        examples: entry.examples,
      }),
    )
    .sort(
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

  const sum = emptyCost();
  for (const t of completedTasks) mergeCost(sum, t.cost);
  const perTaskCost = completedTasks.filter((t) => t.cost.usd !== null);
  // No cost at all, whether its turns reported none or it had no turn to report one.
  const noCost = completedTasks.filter((t) => t.cost.usd === null);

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
        median(perTaskCost.map((t) => t.cost.usd as number)),
        perTaskCost.map((t) => t.taskId),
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
  cancelled:
    "Tasks whose last terminal event in the range set the status cancelled.",
  costSum:
    "The sum of usage.costUsd over every agent turn of the completed tasks in the range, judge turns included; a turn whose adapter reported no cost is never counted as zero. It links to the completed tasks that reported a cost, or, when none did, to the completed tasks themselves.",
  costMedian:
    "The middle per-task cost of the completed tasks that reported one, the mean of the two middle ones when their number is even.",
  costTasksNotReported:
    "Completed tasks in the range with no reported cost at all, a task whose agent turns reported none and a task with no agent turn alike.",
  costTurnsNotReported:
    "Agent turns of the completed tasks in the range whose adapter reported no cost.",
  gateAnswers:
    "gate.answered events of the tasks in the range; the mean is that count divided by the tasks in the range.",
  gateAnswersPerson:
    "Gate answers recorded as typed by a person in an interactive terminal.",
  gateAnswersNonInteractive:
    "Gate answers recorded as non-interactive, or from a script, test, CI or bot channel or operator: counted apart and never as a person’s.",
  kickbacks:
    "edge.chosen events marked kickback: an edge that followed a gate answer and sent the work back to a stage the task had already passed.",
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

export type NumberKey = keyof typeof NUMBER_DEFINITIONS;
