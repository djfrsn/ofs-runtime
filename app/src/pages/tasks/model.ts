/**
 * The tasks of the answer as the rows of the list: which tab each is under, what its row says, and
 * which of them are shown for the filters. Pure, so each rule is tested alone.
 */
import { shownPull } from "../../data/pulls.ts";
import { startKey, startWord } from "../../data/start.ts";
import { moneyText, timeText } from "../../kit/format.ts";
import type { LongRow } from "../../kit/long-rows.tsx";
import type { RowMark } from "../../kit/row-mark.tsx";
import { taskAddress } from "../../shell/address.ts";
import { doerOf } from "../../data/who.ts";
import type { Filters, Finisher, Sort, TabId } from "./filters.ts";
import { guaranteesOf } from "./guarantees.ts";
import { looksFinishedOf } from "./looks-finished.ts";
import type { CostData, TaskData, TasksData } from "./reads.ts";
import { searchFor } from "./search.ts";
import { type Told, tipOf } from "./tip.ts";
import { stageName } from "../../kit/stage-words.ts";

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
 * accepts what holds it, nothing else moves it, not even the answer to its gate. One whose worker
 * asked for the gate it waits at is blocked, and not among those that wait at any other gate. A
 * status this page does not know is under no tab but the first. One a person landed is finished,
 * whatever its status.
 */
export function tabOf(task: TaskData): StateTabId | undefined {
  if (task.finishedByHand !== undefined) return "completed";
  if (isHeld(task)) return "held";
  return task.blocked && task.status === "waiting_gate"
    ? "blocked"
    : OWN_TAB.get(task.status);
}

/**
 * A cost as it is read: a sum that misses turns is a lower bound ("≥"), one the runtime estimated is
 * marked ("~"), and one nobody reported is a dash, never $0.00. An agent says what a turn cost when
 * it ends, so a task that is `working` in its first turn has no cost yet.
 */
export function costOf(cost: CostData, working = false): Told["cost"] {
  const { usd, estimatedUsd, reported, estimated, notReported } = cost;
  const missing =
    notReported === 1
      ? "1 turn reported no cost"
      : `${notReported.toLocaleString("en-US")} turns reported no cost`;
  if (reported + estimated + notReported === 0)
    return {
      text: "—",
      detail: working
        ? "Told when the first turn ends"
        : "No agent has taken a turn",
    };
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

/** What a hold waits for. The server's own sentence names the task and the command first. */
const heldFor = ({ kind, message }: { kind: string; message: string }) =>
  kind === "factory-changed"
    ? "The factory's files changed since it started"
    : message;

type Said = Pick<LongRow, "mark" | "state" | "pill" | "place">;

const plain = (word: string, detail: string) =>
  ({ state: "none", word, detail }) as const;

/** The stage a task is at, by its name, with the identifier as the title. */
const placeOf = ({ stage }: TaskData): LongRow["place"] =>
  stage === undefined ? undefined : { text: stageName(stage), detail: stage };

/** `Failed at Early result`; without a stage, `Failed`. */
const wasAt = (state: string, stage: string | undefined) =>
  stage === undefined ? state : `${state} at ${stageName(stage)}`;

/** A task whose work was found or marked done keeps its status, and says so with the commit of it. */
function resolvedOf(task: TaskData, mark: RowMark, state: string): Said {
  const { resolved, stage } = task;
  if (resolved === undefined) return { mark, state };
  const was = wasAt(state, stage);
  return {
    mark,
    state: `${state}, resolved`,
    pill: {
      state: "ok",
      word: "Resolved",
      detail: `${was}. Resolved by ${doerOf(resolved).words}: ${resolved.note}`,
    },
    place:
      resolved.commit === undefined
        ? undefined
        : { text: resolved.commit.slice(0, 7) },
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
      word: wasAt("Failed", stage),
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

/** When a waiting task goes on, and what it waits for: its command's words, or its agent's limit. */
function waitWords({ retryDueAt, waiting }: TaskData): string {
  if (retryDueAt === undefined)
    return waiting ?? "Its stage's command asked to be run again later";
  const at = timeText(retryDueAt);
  return waiting === undefined
    ? `Its stage's command runs again at ${at}`
    : `Goes on at ${at}: ${waiting}`;
}

function runningOf(task: TaskData, runtimeAlive: boolean): Said {
  const { status } = task;
  const place = placeOf(task);
  const said = { mark: "running", state: "Running", place } as const;
  if (status === "waiting_retry")
    return {
      ...said,
      pill: plain("Waiting to run again", waitWords(task)),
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
  const was = status === "cancelled" ? "Cancelled" : wasAt("Failed", stage);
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
  const { status } = task;
  const place = placeOf(task);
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
    case "blocked":
      return {
        mark: "blocked",
        state: "Blocked",
        pill: {
          state: "warn",
          word: "Needs a decision",
          detail: "Its worker asked for one before it goes on",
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
  /** All a search looks through, in lower case, one thing on a line. */
  readonly words: string;
}

function listed(task: TaskData, data: TasksData, every: boolean): Listed {
  const { id, name, ticket, title, rework, stepIns, factory } = task;
  // By its name alone, or by the key people report it by, or by the first line of its request.
  const text = [name, ticket, title, id].find((word) => word) ?? id;
  const said = saidOf(task, data.runtimeAlive);
  const cost = costOf(task.cost, task.status === "running");
  const row: LongRow = {
    id,
    to: { kind: "inside", path: taskAddress(factory.id, id) },
    text,
    key: ticket === text ? undefined : ticket,
    ...said,
    start: startWord(task.startedBy),
    pull: shownPull(task.pull, data.now),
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
    // As it is written in a filter and in the factory's file, and as the row names it.
    task.stage,
    task.stage && stageName(task.stage),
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
    blocked: 0,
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

/** The automations that started a task of the list, by name. */
export const automationsOf = (list: readonly Listed[]): string[] =>
  [
    ...new Set(
      list.flatMap(({ task: { startedBy } }) =>
        startedBy?.kind === "trigger" ? [startedBy.automation] : [],
      ),
    ),
  ].toSorted();

function passes({ task, tab }: Listed, filters: Filters): boolean {
  const { ids, factory, stage, trigger } = filters;
  if (filters.tab !== "all" && tab !== filters.tab) return false;
  if (filters.by !== "all") {
    const byHand = task.finishedByHand !== undefined;
    if (byHand !== (filters.by === "hand")) return false;
  }
  if (ids.length > 0 && !ids.includes(task.id)) return false;
  if (factory !== "" && task.factory.id !== factory) return false;
  if (stage !== "" && task.stage !== stage) return false;
  return trigger === "" || startKey(task.startedBy) === trigger;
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

/** From when it was created to when it finished; a task that has not finished has no such time. */
function tookMs({ task: { createdAt, finishedAt } }: Listed): number {
  const took = Date.parse(finishedAt ?? "") - Date.parse(createdAt);
  return Number.isNaN(took) ? -1 : took;
}

/** By the name of the stage each stands at or stood at last; those that were at none come after. */
function byStage(a: Listed, b: Listed): number {
  const [one, other] = [a.task.stage, b.task.stage];
  if (one === undefined || other === undefined)
    return (
      Number(one === undefined) - Number(other === undefined) || newest(a, b)
    );
  return one.localeCompare(other) || newest(a, b);
}

const ORDERS = {
  newest,
  oldest: (a, b) => newest(b, a),
  finished: lastFinished,
  cost: (a, b) => spent(b) - spent(a) || newest(a, b),
  slowest: (a, b) => tookMs(b) - tookMs(a) || newest(a, b),
  stage: byStage,
} satisfies Record<Sort, (a: Listed, b: Listed) => number>;

/** The tasks the filters leave, in their order. */
export function tasksFor(list: readonly Listed[], filters: Filters): Listed[] {
  const found = searchFor(filters.q);
  return list
    .filter((one) => passes(one, filters) && found(one.words))
    .toSorted(ORDERS[filters.sort]);
}

/** The same as the rows of the list. */
export const rowsFor = (list: readonly Listed[], filters: Filters): LongRow[] =>
  tasksFor(list, filters).map(({ row }) => row);
