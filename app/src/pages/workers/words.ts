/** What the Workers page says of what it read: every number is the server's, and none is made here. */
import { agoText, moneyText } from "../../kit/format.ts";
import type { RowMark } from "../../kit/long-rows.tsx";
import type { WorkerTask } from "../../kit/worker-card.tsx";
import type { StageChip } from "../../kit/worker-parts.tsx";
import { pageAddress, taskAddress } from "../../shell/address.ts";
import { lookOfStage } from "./looks.ts";
import type {
  MapData,
  NumbersData,
  RuleData,
  StageData,
  TaskData,
  TasksData,
  WorkerData,
} from "./reads.ts";

/** A worker's id names it in the address: a shared one has parts (`warp/core/triage`). */
export const workerAddress = (factory: string, worker: string) =>
  pageAddress(factory, "workers", ...worker.split("/"));

export const stageAddress = (factory: string, stage: string) =>
  `${pageAddress(factory, "blueprint")}?at=${encodeURIComponent(`stage:${stage}`)}`;

/** The scope every task runs in: who drives it has the whole task. */
const ROOT = "scope root";

/** The stages a worker is on by name: a scope it drives is the stage that holds it. */
export function stagesOf(worker: WorkerData): string[] {
  const names = worker.runs
    .filter((run) => run !== ROOT)
    .map((run) => run.replace(/^scope /, ""));
  return [...new Set(names)];
}

export const drivesTask = (worker: WorkerData) => worker.runs.includes(ROOT);

export function chipsOf(worker: WorkerData, map: MapData): StageChip[] {
  const stages = map.blueprint?.stages ?? [];
  return stagesOf(worker).map((name) => ({
    name,
    ...lookOfStage(stages.find((stage) => stage.name === name)),
  }));
}

/** The stages of the blueprint a worker is on, in its order. */
export function staffedBy(worker: WorkerData, map: MapData): StageData[] {
  const names = stagesOf(worker);
  const stages = map.blueprint?.stages ?? [];
  return stages.filter((stage) => names.includes(stage.name));
}

/** What the worker did in the 30 days; undefined where the numbers have no task of it. */
export const groupOf = (worker: string, numbers: NumbersData | undefined) =>
  numbers?.groups.find((group) => group.key === worker);

const costText = (usd: number | null | undefined) =>
  usd === null || usd === undefined ? undefined : moneyText(usd);

const LOWER_BOUND = "A lower bound: some turns report no cost";

/** The cost of a task of a worker, in words. */
export interface CostWords {
  /** Undefined where there is no cost to show. */
  readonly text?: string;
  /** What the figure is of, under it. */
  readonly note: string;
}

/**
 * The cost of a task of a worker, as one true thing. The numbers count every task of the worker
 * that ended, and take the median of the completed ones that reported a cost: where none did
 * there is no median, and the words say that of the tasks, not "median". Where some turns of
 * those tasks reported none, the median is a lower bound and is marked as one.
 */
export function costOf(
  group: NumbersData["groups"][number] | undefined,
): CostWords {
  if (group === undefined) return { note: "No task in 30 days" };
  const { median, turnsNotReported } = group.cost;
  if (median.value === null)
    return {
      note:
        group.tasks === 1
          ? "The 1 task in 30 days was not completed with a reported cost"
          : `None of ${group.tasks} tasks in 30 days was completed with a reported cost`,
    };
  const behind = median.tasks.length;
  const of =
    behind === group.tasks ? `${behind}` : `${behind} of ${group.tasks}`;
  const note = `Median, ${of} ${group.tasks === 1 ? "task" : "tasks"} in 30 days`;
  // A task with no cost at all is not behind the median, and its turns do not lower it.
  const missing = new Set(turnsNotReported.tasks);
  return median.tasks.some((task) => missing.has(task))
    ? { text: `≥ ${moneyText(median.value)}`, note: `${note}. ${LOWER_BOUND}` }
    : { text: moneyText(median.value), note };
}

const counted = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

/** The workers counted: all, those from a shared base, and those of this factory on no stage. */
export function countsOf(workers: readonly WorkerData[]) {
  const shared = workers.filter(
    (worker) => worker.sharedBase !== undefined || !worker.local,
  );
  const idle = workers.filter(
    (worker) => worker.local && worker.runs.length === 0,
  );
  return {
    all: counted(workers.length, "worker", "workers"),
    shared: shared.length,
    idle: idle.length,
  };
}

/** One rule of the policy, as a chip says it: what it is about, and where. */
export function ruleText(rule: RuleData): string {
  const about = rule.kinds?.join(", ") ?? "any tool";
  const where = [
    rule.location === undefined ? "" : `${rule.location} the workspace`,
    ...(rule.commands ?? []).map((command) => `command /${command}/`),
    ...(rule.tools ?? []).map((tool) => `tool /${tool}/`),
    ...(rule.paths ?? []).map((path) => `path /${path}/`),
    ...(rule.under ?? []).map((folder) => `under ${folder}`),
  ].filter((part) => part !== "");
  return where.length === 0 ? about : `${about} · ${where.join(" · ")}`;
}

/** How the stages a worker is on keep its conversation: one answer where they agree. */
export function sessionText(stages: readonly StageData[]): string {
  const kinds = new Set(stages.map((stage) => stage.conversation ?? ""));
  kinds.delete("");
  if (kinds.size === 0) return "Not said";
  if (kinds.size > 1) return "Differs by stage";
  return kinds.has("fresh")
    ? "A new conversation for each visit"
    : "One conversation per task";
}

/** The mark and the word the list of tasks has for each status. */
const STATES = new Map<string, readonly [RowMark, string]>([
  ["queued", ["queued", "Queued"]],
  ["running", ["running", "Running"]],
  ["waiting_gate", ["waiting", "Waiting for you"]],
  ["waiting_retry", ["running", "Waiting to run again"]],
  ["completed", ["done", "Completed"]],
  ["failed", ["failed", "Failed"]],
  ["cancelled", ["ended", "Cancelled"]],
]);

const since = (task: TaskData) => task.statusSince ?? task.createdAt;

/** The tasks that stand at a stage the worker is on, the one that changed last first. */
export function tasksAt(
  stages: readonly string[],
  tasks: TasksData | undefined,
): TaskData[] {
  if (tasks === undefined) return [];
  return tasks.tasks
    .filter((task) => task.stage !== undefined && stages.includes(task.stage))
    .toSorted((a, b) => since(b).localeCompare(since(a)));
}

/** `12m ago`; what is no count of time stands as it is (`now`, `yesterday`). */
function agoOf(at: string, now: string): string {
  const ago = agoText(at, now);
  return /^\d/.test(ago) ? `${ago} ago` : ago;
}

export function taskRow(
  task: TaskData,
  factory: string,
  now: string,
): WorkerTask {
  const [mark, word] = STATES.get(task.status) ?? ["queued", task.status];
  return {
    id: task.id,
    to: taskAddress(factory, task.id),
    title: task.name ?? task.title,
    mark,
    word,
    stage: task.stage,
    cost: costText(task.cost.usd) ?? "–",
    age: agoOf(since(task), now),
  };
}

/** The body of a worker's file: what follows its head between the two fences. */
export function bodyOf(text: string): string {
  const head = /^---\n[\s\S]*?\n---\n?/.exec(text);
  return (head === null ? text : text.slice(head[0].length)).trim();
}
