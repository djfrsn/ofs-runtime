/**
 * The tasks of the answer as the rows of the list: which tab each is under, what its row says, and
 * which of them are shown for the filters. Pure, so each rule is tested alone.
 */
import { moneyText, timeText } from "../../kit/format.ts";
import type { LongRow } from "../../kit/long-rows.tsx";
import type { RowMark } from "../../kit/row-mark.tsx";
import { taskAddress } from "../../shell/address.ts";
import { doerOf } from "../../data/who.ts";
import type { Filters, Finisher, Sort, TabId } from "./filters.ts";
import { guaranteesOf } from "./guarantees.ts";
import { looksFinishedOf } from "./looks-finished.ts";
import type { CostData, TaskData, TasksData } from "./reads.ts";
import { type Told, tipOf } from "./tip.ts";

/** A tab of one state. Every task is under one of them at most, so the counts add up. */
export type StateTabId = Exclude<TabId, "all">;

const ENDED: ReadonlySet<string> = new Set([
  "completed",
  "failed",
  "cancelled",
]);

const OWN_TAB: ReadonlyMap<string, StateTabId> = new Map([
  ["waiting_gate", "waiting_gate"],
  ["running", "running"],
  // Between two runs of a command stage: under way, and nobody has to do anything.
  ["waiting_retry", "running"],
  ["queued", "queued"],
  ["completed", "completed"],
  ["failed", "failed"],
  ["cancelled", "cancelled"],
]);

const isHeld = ({ status, holds = [] }: TaskData) =>
  holds.length > 0 && !ENDED.has(status);

/**
 * The tab a task is under. One that is held is under Held whatever else it is: until a person
 * accepts what holds it, nothing else moves it, not even the answer to its gate. A status this page
 * does not know is under no tab but the first. One a person landed is finished, whatever its status.
 */
export function tabOf(task: TaskData): StateTabId | undefined {
  if (task.finishedByHand !== undefined) return "completed";
  return isHeld(task) ? "held" : OWN_TAB.get(task.status);
}

/**
 * A cost as it is read: a sum that misses turns is a lower bound ("≥"), one the runtime estimated is
 * marked ("~"), and one nobody reported is a dash, never $0.00.
 */
export function costOf(cost: CostData): Told["cost"] {
  const { usd, estimatedUsd, reported, estimated, notReported } = cost;
  const missing =
    notReported === 1
      ? "1 turn reported no cost"
      : `${notReported.toLocaleString("en-US")} turns reported no cost`;
  if (reported + estimated + notReported === 0)
    return { text: "—", detail: "No agent has taken a turn" };
  if (usd !== null && notReported > 0)
    return { text: `≥ ${moneyText(usd)}`, detail: `A lower bound: ${missing}` };
  if (usd !== null)
    return { text: moneyText(usd), detail: "As the agents reported it" };
  if (estimatedUsd !== null)
    return {
      text: `~ ${moneyText(estimatedUsd)}`,
      detail: "Estimated by the runtime: no turn reported a cost",
    };
  return { text: "—", detail: `Not reported: ${missing}` };
}

/** How the task was started, in a word; nothing where the server does not say. */
function startOf({ startedBy }: TaskData): LongRow["start"] {
  if (startedBy === undefined) return undefined;
  if (startedBy.kind === "manual")
    return { text: "Manual", detail: "Started by hand" };
  const { automation, key } = startedBy;
  return {
    text: automation,
    detail: `Started by the poll trigger ${automation} for ${key}`,
  };
}

/** What a hold waits for. The server's own sentence names the task and the command first. */
const heldFor = ({ kind, message }: { kind: string; message: string }) =>
  kind === "factory-changed"
    ? "The factory's files changed since it started"
    : message;

type Said = Pick<LongRow, "mark" | "state" | "pill" | "place">;

const plain = (word: string, detail: string) =>
  ({ state: "none", word, detail }) as const;

/** A task whose work was found or marked done keeps its status, and says so with the commit of it. */
function resolvedOf(task: TaskData, mark: RowMark, state: string): Said {
  const { resolved, stage } = task;
  if (resolved === undefined) return { mark, state };
  const was = stage === undefined ? state : `${state} at ${stage}`;
  return {
    mark,
    state: `${state}, resolved`,
    pill: {
      state: "ok",
      word: "Resolved",
      detail: `${was}. Resolved by ${doerOf(resolved).words}: ${resolved.note}`,
    },
    place: resolved.commit?.slice(0, 7),
  };
}

function failedOf(task: TaskData): Said {
  const { stage, failureReason = "no reason is recorded" } = task;
  if (task.resolved !== undefined) return resolvedOf(task, "failed", "Failed");
  const looks = looksFinishedOf(task, "failed" as const, "Failed");
  if (looks !== undefined) return looks;
  return {
    mark: "failed",
    state: "Failed",
    pill: {
      state: "fail",
      word: stage === undefined ? "Failed" : `Failed at ${stage}`,
      detail: failureReason,
    },
  };
}

function cancelledOf(task: TaskData): Said {
  if (task.resolved !== undefined)
    return resolvedOf(task, "ended", "Cancelled");
  const looks = looksFinishedOf(task, "ended" as const, "Cancelled");
  if (looks !== undefined) return looks;
  return {
    mark: "ended",
    state: "Cancelled",
    pill: plain("Cancelled", "A person cancelled it"),
  };
}

function runningOf(task: TaskData, runtimeAlive: boolean): Said {
  const { stage: place, status, retryDueAt } = task;
  const said = { mark: "running", state: "Running", place } as const;
  if (status === "waiting_retry")
    return {
      ...said,
      pill: plain(
        "Waiting to run again",
        retryDueAt === undefined
          ? "Its stage's command asked to be run again later"
          : `Its stage's command runs again at ${timeText(retryDueAt)}`,
      ),
    };
  if (runtimeAlive) return said;
  return {
    ...said,
    pill: plain(
      "No runner",
      "It was running when the runner stopped, and goes on when one is started",
    ),
  };
}

/** A task a person landed: how the factory itself ended it is the title of the word. */
function handOf(task: TaskData): Said {
  const { resolved, stage, status, finishedByHand } = task;
  const at = stage === undefined ? "" : ` at ${stage}`;
  const was = status === "cancelled" ? "Cancelled" : `Failed${at}`;
  return {
    mark: "hand",
    state: "Finished by hand",
    pill: {
      state: "hand",
      word: "Finished by hand",
      code: finishedByHand?.commit?.slice(0, 7),
      detail:
        resolved === undefined
          ? "A person merged it"
          : `${was}. Finished by ${doerOf(resolved).words}: ${resolved.note}`,
    },
  };
}

/** What the mark and the words beside the name say of the task. */
function saidOf(task: TaskData, runtimeAlive: boolean): Said {
  const { stage: place, status } = task;
  if (task.finishedByHand !== undefined) return handOf(task);
  switch (tabOf(task)) {
    case "held":
      return {
        mark: "held",
        state: "Held",
        pill: {
          state: "held",
          word: "Held",
          detail: (task.holds ?? []).map(heldFor).join(" · "),
        },
        place,
      };
    case "waiting_gate":
      return {
        mark: "waiting",
        state: "Waiting on you",
        pill: {
          state: "warn",
          word: "Waiting on you",
          detail: "A gate of this task is open",
        },
        place,
      };
    case "running":
      return runningOf(task, runtimeAlive);
    case "queued":
      return {
        mark: "queued",
        state: "Queued",
        pill: plain("Queued", "It waits for a free slot of the runner"),
      };
    case "completed":
      return { mark: "done", state: "Complete" };
    case "failed":
      return failedOf(task);
    case "cancelled":
      return cancelledOf(task);
    case undefined:
      return {
        mark: "ended",
        state: status,
        pill: plain(status, "A state this page does not know"),
        place,
      };
  }
}

/** A task with what the list needs of it besides its row. */
export interface Listed {
  readonly task: TaskData;
  readonly tab: StateTabId | undefined;
  readonly row: LongRow;
  /** All a search looks through, in lower case. */
  readonly words: string;
}

function listed(task: TaskData, data: TasksData, every: boolean): Listed {
  const { id, name, ticket, title, rework, stepIns, factory } = task;
  // By its name alone, or by the key people report it by, or by the first line of its request.
  const text = [name, ticket, title, id].find((word) => word) ?? id;
  const said = saidOf(task, data.runtimeAlive);
  const cost = costOf(task.cost);
  const row: LongRow = {
    id,
    to: { kind: "inside", path: taskAddress(factory.id, id) },
    text,
    key: ticket === text ? undefined : ticket,
    ...said,
    start: startOf(task),
    cost: cost.text,
    at: task.createdAt,
    ...(stepIns !== undefined && { stepIns }),
    ...(rework > 0 && { back: rework }),
    ...guaranteesOf(task),
    tip: () => tipOf(task, { row: said, cost, now: data.now }),
  };
  const words = [
    id,
    name,
    ticket,
    title,
    task.stage,
    said.state,
    said.pill?.word,
    every && factory.name,
  ]
    .filter((word) => word)
    .join("\n")
    .toLowerCase();
  return { task, tab: tabOf(task), row, words };
}

/**
 * Every task of the answer, in the server's order: newest first. Of `every` factory, a search looks
 * through the name of the factory too.
 */
export const listOf = (data: TasksData, every = false): Listed[] =>
  data.tasks.map((task) => listed(task, data, every));

/** What each factory of the answer is called, by its id: two checkouts of one have one name. */
export const factoryNames = ({
  factories,
}: TasksData): ReadonlyMap<string, string> =>
  new Map(
    factories.map(({ id, name }) => [
      id,
      factories.filter((other) => other.name === name).length > 1
        ? `${name} (${id})`
        : name,
    ]),
  );

/** How many tasks are under each tab, whatever else narrows the list. */
export function countsOf(list: readonly Listed[]) {
  const counts = {
    waiting_gate: 0,
    running: 0,
    queued: 0,
    held: 0,
    completed: 0,
    failed: 0,
    cancelled: 0,
  } satisfies Record<StateTabId, number>;
  for (const { tab } of list) if (tab !== undefined) counts[tab] += 1;
  return counts;
}

/** How many tasks of the tab Complete each finished, whatever else narrows the list. */
export function finishersOf(list: readonly Listed[]) {
  const done = list.filter(({ tab }) => tab === "completed");
  const hand = done.filter(({ task }) => task.finishedByHand).length;
  return {
    all: done.length,
    factory: done.length - hand,
    hand,
  } satisfies Record<Finisher, number>;
}

/** `manual`, or `by:<automation>`; empty where the server does not say how a task was started. */
export function triggerOf({ startedBy }: TaskData): string {
  if (startedBy === undefined) return "";
  return startedBy.kind === "manual" ? "manual" : `by:${startedBy.automation}`;
}

/** The automations that started a task of the list, by name. */
export const automationsOf = (list: readonly Listed[]): string[] =>
  [
    ...new Set(
      list.flatMap(({ task: { startedBy } }) =>
        startedBy?.kind === "trigger" ? [startedBy.automation] : [],
      ),
    ),
  ].toSorted();

function matches({ task, tab, words }: Listed, filters: Filters): boolean {
  const { ids, factory, stage, trigger, q } = filters;
  if (filters.tab !== "all" && tab !== filters.tab) return false;
  if (filters.by !== "all") {
    const byHand = task.finishedByHand !== undefined;
    if (byHand !== (filters.by === "hand")) return false;
  }
  if (ids.length > 0 && !ids.includes(task.id)) return false;
  if (factory !== "" && task.factory.id !== factory) return false;
  if (stage !== "" && task.stage !== stage) return false;
  if (trigger !== "" && triggerOf(task) !== trigger) return false;
  return words.includes(q.trim().toLowerCase());
}

const newest = (a: Listed, b: Listed) =>
  b.task.createdAt.localeCompare(a.task.createdAt) ||
  b.task.id.localeCompare(a.task.id);

/** A task that has not finished has no such time: it comes after every one that has. */
function lastFinished(a: Listed, b: Listed): number {
  const [one = "", other = ""] = [a.task.finishedAt, b.task.finishedAt];
  return other.localeCompare(one) || newest(a, b);
}

const spent = ({ task: { cost } }: Listed) =>
  cost.usd ?? cost.estimatedUsd ?? -1;

const ORDERS = {
  newest,
  oldest: (a, b) => newest(b, a),
  finished: lastFinished,
  cost: (a, b) => spent(b) - spent(a) || newest(a, b),
} satisfies Record<Sort, (a: Listed, b: Listed) => number>;

/** The rows the filters leave, in their order. */
export const rowsFor = (list: readonly Listed[], filters: Filters): LongRow[] =>
  list
    .filter((one) => matches(one, filters))
    .toSorted(ORDERS[filters.sort])
    .map(({ row }) => row);
