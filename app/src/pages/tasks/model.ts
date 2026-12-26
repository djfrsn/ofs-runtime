/**
 * The tasks of the answer as the rows of the list: which tab each is under, what its row says, and
 * which of them are shown for the filters. Pure, so each rule is tested alone.
 */
import { againAt } from "../../data/clock-words.ts";
import {
  nowWords,
  PAUSED,
  queuedFor,
  STARTING,
  YOURS,
} from "../../data/doing.ts";
import { heldWord, holdText } from "../../data/held-words.ts";
import { isPaused, waitOf, waitsForMachine } from "../../data/under-way.ts";
import { shownPull } from "../../data/pulls.ts";
import { startKey, startWord } from "../../data/start.ts";
import { moneyText } from "../../kit/format.ts";
import type { LongRow } from "../../kit/long-rows.tsx";
import type { RowMark } from "../../kit/row-mark.tsx";
import { shownStates, statesOf } from "../../data/task-states.ts";
import { titledOf } from "../../data/title.ts";
import { taskAddress } from "../../shell/address.ts";
import { doerOf } from "../../data/who.ts";
import type { Filters, Finisher, Sort, TabId } from "./filters.ts";
import { guaranteesOf } from "./guarantees.ts";
import { looksFinishedOf } from "./looks-finished.ts";
import type { CostData, TaskData, TasksData } from "./reads.ts";
import { searchFor } from "./search.ts";
import { modelName } from "../../kit/model-name.ts";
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
 * asked for the gate it waits at is blocked, and not among those that wait at any other gate. One
 * that waits to run a step again is waiting and not running, and one that waits for a person's merge
 * waits on them. A status this page does not know is under no tab but the first. One a person landed
 * is finished, whatever its status.
 */
export function tabOf(task: TaskData): StateTabId | undefined {
  if (task.finishedByHand !== undefined) return "completed";
  if (isHeld(task)) return "held";
  const wait = waitOf(task);
  if (wait !== undefined) return wait === "person" ? "waiting_gate" : "waiting";
  return task.blocked && task.status === "waiting_gate"
    ? "blocked"
    : OWN_TAB.get(task.status);
}

interface ShownCost {
  readonly text: string;
  readonly detail: string;
}

/**
 * A cost as it is read: a sum that misses turns is a lower bound ("≥"), one the runtime estimated is
 * marked ("~"), and one nobody reported is a dash, never $0.00. An agent says what a turn cost when
 * it ends, so a task that is `working` in its first turn has no cost yet.
 */
export function costOf(cost: CostData, working = false): ShownCost {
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
    return {
      text: `≥ ${moneyText(usd)}`,
      detail: `${missing}, so the real cost may be higher`,
    };
  if (usd !== null)
    return { text: moneyText(usd), detail: "As the agents reported it" };
  if (estimatedUsd !== null)
    return {
      text: `~ ${moneyText(estimatedUsd)}`,
      detail: "Estimated by the runtime: no turn reported a cost",
    };
  return { text: "—", detail: `Not reported: ${missing}` };
}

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
      detail: `${was} · Resolved by ${doerOf(resolved).words}: ${resolved.note}`,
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
    pill: plain("Cancelled", "Cancelled by a person"),
  };
}

/** What it waits for, in the words of its card, what else is known of the wait, and when it goes on. */
function waitingOf(task: TaskData, now: string): Said {
  const { state, now: more, count, who } = nowWords(task, now);
  const done = count && `${count.done} of ${count.of} done`;
  const { doing, retryDueAt } = task;
  // The words of a usage limit are its time.
  const isLimit = doing?.kind === "limit";
  // Without a runner nothing is tried, whatever time was set.
  const again =
    doing?.kind === "offline"
      ? undefined
      : againAt("Tries again", retryDueAt, now);
  const known = isLimit ? who?.text : (more ?? done);
  return {
    mark: "queued",
    state: "Waiting",
    pill: {
      ...plain(state, known ?? "Not using a runner slot"),
      when: isLimit ? more : again,
    },
    place: placeOf(task),
  };
}

function runningOf(task: TaskData, now: string): Said {
  const place = placeOf(task);
  if (waitsForMachine(task)) {
    const { state, now: more = "" } = nowWords(task, now);
    return { mark: "running", state, pill: plain(state, more), place };
  }
  if (!isPaused(task))
    return {
      mark: "running",
      state: task.stage === undefined ? STARTING : "Running",
      place,
    };
  return {
    mark: "paused",
    state: PAUSED.word,
    pill: plain(PAUSED.word, PAUSED.detail),
    place,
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
          ? "Landed by a person"
          : `${was} · Finished by ${doerOf(resolved).words}: ${resolved.note}`,
    },
  };
}

/** What the mark and the words beside the name say of the task. */
function saidOf(task: TaskData, now: string): Said {
  const { status } = task;
  const place = placeOf(task);
  if (task.finishedByHand !== undefined) return handOf(task);
  switch (tabOf(task)) {
    case "held":
      return {
        mark: "held",
        state: heldWord(task),
        pill: {
          state: "held",
          word: heldWord(task),
          detail: (task.holds ?? []).map(holdText).join(" · "),
        },
        place,
      };
    case "blocked":
      return {
        mark: "blocked",
        state: YOURS.blocked,
        pill: {
          state: "warn",
          word: YOURS.blocked,
          detail: "Decision needed by the worker",
        },
        place,
      };
    case "waiting_gate":
      return {
        mark: "waiting",
        state: YOURS.waiting,
        pill: {
          state: "warn",
          word: YOURS.waiting,
          detail: waitOf(task) === "person" ? "Merge needed" : "Gate open",
        },
        place,
      };
    case "waiting":
      return waitingOf(task, now);
    case "running":
      return runningOf(task, now);
    case "queued":
      return {
        mark: "queued",
        state: "Queued",
        pill: plain("Queued", queuedFor(task.doing?.kind !== "offline")),
      };
    case "completed":
      return { mark: "done", state: "Completed" };
    case "failed":
      return failedOf(task);
    case "cancelled":
      return cancelledOf(task);
    case undefined:
      return {
        mark: "ended",
        state: status,
        pill: plain(status, "Unknown state"),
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
  const said = saidOf(task, data.now);
  const cost = costOf(task.cost, task.status === "running");
  const states = statesOf(task);
  const row: LongRow = {
    id,
    to: { kind: "inside", path: taskAddress(factory.id, id) },
    ...titledOf(task),
    ...said,
    start: startWord(task.startedBy),
    pull: shownPull(task.pull, data.now),
    cost: cost.text,
    at: task.createdAt,
    ...(stepIns !== undefined && { stepIns }),
    ...(rework > 0 && { back: rework }),
    ...guaranteesOf(task),
    ...(states !== undefined && {
      states: { states: shownStates(states, task), reached: states.reached },
    }),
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
    // The model that has the turn, by its id and as it is shown.
    task.doing?.kind === "agent" && task.doing.model,
    task.doing?.kind === "agent" && modelName(task.doing.model ?? ""),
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
    waiting: 0,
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

/** How many tasks of the tab Completed each finished, whatever else narrows the list. */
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
