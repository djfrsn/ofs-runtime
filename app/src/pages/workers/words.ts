/** What the Workers page says of what it read: every number is the server's, and none is made here. */
import { boundedText } from "../../data/cost.ts";
import { agoText, moneyText } from "../../kit/format.ts";
import type { RowMark } from "../../kit/row-mark.tsx";
import type { WorkerTask } from "../../kit/worker-card.tsx";
import type { StageChip } from "../../kit/worker-parts.tsx";
import { titledOf } from "../../data/title.ts";
import { pageAddress, taskAddress } from "../../shell/address.ts";
import { lookOfStage } from "./looks.ts";
import type { WorkerLook } from "../../kit/worker-icon.tsx";
import { workerName } from "../../kit/stage-words.ts";
import { pictureAddress } from "./reads.ts";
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

/** What is drawn for a worker of the factory: its own picture, or the icon the server chose. */
export const lookOfWorker = (
  factory: string,
  {
    id,
    icon,
  }: {
    readonly id: string;
    readonly icon?:
      | (Partial<NonNullable<WorkerData["icon"]>> & { readonly name: string })
      | undefined;
  },
): WorkerLook => ({
  icon: icon?.name ?? "worker",
  picture:
    icon?.picture === undefined ? undefined : pictureAddress(factory, id),
});

/** Which icon a worker has, and why: "Lifecycle, from its role". */
export function iconText({ icon }: WorkerData): string {
  if (icon === undefined) return "Robot, as the server names none";
  if (icon.problem !== undefined)
    return "Robot, as the icon in its file cannot be drawn";
  if (icon.picture !== undefined) return `${icon.picture}, from its file`;
  if (icon.from === "none") return "Robot, as its role has no icon";
  const name = icon.name === "worker" ? "Robot" : workerName(icon.name);
  return `${name}, from its ${icon.from}`;
}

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

/** What the worker did in the 30 days; undefined where the numbers have no turn of it. */
export const turnsOf = (worker: string, numbers: NumbersData | undefined) =>
  numbers?.workerTurns.find((one) => one.worker === worker);

const costText = (usd: number | null | undefined) =>
  usd === null || usd === undefined ? undefined : moneyText(usd);

/** The cost of a worker's own turns for each task, in words. */
export interface CostWords {
  /** Undefined where the worker took no turn. */
  readonly text?: string;
  /** What the text is for each of, where it is an amount. */
  readonly unit?: "per task";
  /** What the figure is of, under it. */
  readonly note: string;
}

/**
 * What a worker's own turns cost for each task it took one in, by the rule every sum of cost has:
 * what was reported, `≥` before it where a turn is not in it; without a reported cost the
 * estimate, marked `~`; and with neither, that none was reported.
 */
export function costOf(
  own: NumbersData["workerTurns"][number] | undefined,
): CostWords {
  if (own === undefined) return { note: "No turn in 30 days" };
  const { cost, each, estimatedEach, turns } = own;
  const tasks = own.tasks.length;
  const note = `Its own ${counted(turns, "turn", "turns")} in ${counted(tasks, "task", "tasks")} in 30 days`;
  const reported = boundedText(each === null ? null : moneyText(each), cost);
  if (reported !== null) {
    const missing = cost.estimated + cost.notReported;
    return {
      text: reported,
      unit: "per task",
      note:
        missing === 0
          ? note
          : `${note}. ${counted(missing, "turn", "turns")} reported no cost, so the real cost may be higher`,
    };
  }
  if (estimatedEach === null)
    return { text: "Not reported", note: `${note}. None reported a cost` };
  const without = cost.notReported;
  const partial =
    without === 0
      ? ""
      : `, and ${counted(without, "turn has", "turns have")} no estimate either, so the real cost may be higher`;
  return {
    text: `~${moneyText(estimatedEach)}`,
    unit: "per task",
    note: `${note}. An estimate: none reported a cost${partial}`,
  };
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
  ["waiting_gate", ["waiting", "Waiting on you"]],
  ["waiting_retry", ["queued", "Waiting"]],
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
    title: titledOf(task),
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
