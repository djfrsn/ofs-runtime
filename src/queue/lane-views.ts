/** What each lane runs, which of its tasks comes next and why it does not start, as a reader shows it. */
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import {
  NO_SLOT_LEFT,
  type RunLimits,
  slotsAsked,
} from "../runtime/factory-slots.js";
import type { MachineStatus } from "../runtime/machine-status.js";
import { heldInQueue } from "../runtime/runner-holds.js";
import { hasFreeSlot } from "../runtime/slots.js";
import type { WhyNot } from "../runtime/why-not.js";
import { freeOf, type Load, nextAfter, type Turn, usedOf } from "./choose.js";
import type { Facts } from "./facts.js";
import { type Machine, type QueueLane, whyNotStart } from "./load.js";
import type { Lane, Queue, Reserved } from "./model.js";
import { ticketWords } from "./rests.js";

/** The machine as a reader finds it. */
export interface MachineView extends Machine {
  /** A runner is alive: without one nothing starts by itself. One that is stopping starts nothing more. */
  runner: boolean | "stopping";
  /** The slots of the machine that it may use are all taken, whatever its own number says. */
  full: boolean;
}

/** What the readers of the queue know without a machine: nothing runs, and no runner is there. */
export const NO_MACHINE: MachineView = {
  running: [],
  waiting: [],
  runner: false,
  full: false,
};

/** The machine for one factory's queue, from what `runtime.db` says. */
export function machineOf(
  { slots, waiting, runtimeProcess }: MachineStatus,
  entry: RegisteredFactory,
  store: Store | undefined,
  limits: RunLimits,
): MachineView {
  const { id } = entry;
  const createdAt = (taskId: string) => store?.getTask(taskId)?.createdAt ?? 0;
  const runner = runtimeProcess?.alive === true;
  return {
    running: slots
      .filter(({ factoryId }) => factoryId === id)
      .map(({ taskId }) => taskId),
    waiting: waiting
      .filter(({ factoryId }) => factoryId === id)
      .map(({ taskId }) => taskId)
      .toSorted((a, b) => createdAt(a) - createdAt(b)),
    held: (key) => (runner ? heldInQueue(runtimeProcess, id, key) : undefined),
    runner: runner && runtimeProcess.halt === "stopping" ? "stopping" : runner,
    full: !hasFreeSlot(slotsAsked(entry, store, limits), slots),
  };
}

/** Who gets the next slot that frees. */
export type NextFree =
  | { lane: string | null; why: "owed" | "lent" | "reserved" }
  | { other: Reserved };

interface NextView {
  /** Its key in the queue; `null` for a task that was started outside it. */
  key: string | null;
  /** The task that was started for it and waits for a slot. */
  task: string | null;
  /** Nothing but a slot, or a runner, is missing. */
  ready: boolean;
  /** Why it has not started. */
  why: string;
}

export interface LaneRuns {
  /** Its tasks that hold a slot. */
  running: string[];
  /** How many of them are in slots of others. */
  lent: number;
  /**
   * The first of its tasks that could start, or could if neither the queue nor the lane were paused,
   * or else the first that has not begun; `null`: none is left.
   */
  next: NextView | null;
}

const listed = (keys: readonly string[]) => keys.join(", ");

const pausedText = ({ what, stopped }: WhyNot & { is: "paused" }): string => {
  if (stopped !== undefined) return `the queue stopped by itself: ${stopped}`;
  return what === "task" ? "it is paused" : `the ${what} is paused`;
};

/** Why a queued task does not start, in words; undefined for one that could. */
function whyNotText(why: WhyNot): string | undefined {
  if (why.is === "ended")
    return `${why.taskId ?? "its task"} ${why.as === "failed" ? "failed" : "was cancelled"}: retry it, or put it back`;
  if (why.is === "paused") return pausedText(why);
  if (why.is === "details") return "it has no request or no criterion";
  if (why.is === "person") return "a person does it";
  if (why.is === "machine")
    return `it is for the machine ${why.on}, and this one is ${why.here}`;
  if (why.is === "ticket")
    return `${ticketWords(why.commit)}. Drop it, or say that it is to be done all the same with ofs queue set <key> --looked-at`;
  if (why.is === "after") return `it waits until ${listed(why.keys)} landed`;
  if (why.is === "held") return why.text ?? "the runner leaves it alone";
  return why.is === "ready" ? undefined : "it is not in a lane";
}

/** Who gets the next free slot, by the load; `null`: nothing is ready. */
export function nextFreeOf(load: Load): NextFree | null {
  const turn = nextAfter(load);
  if (turn === undefined) return null;
  return "other" in turn ? turn : { lane: turn.lane.name, why: turn.why };
}

function slotText(
  load: Load,
  turn: Turn | undefined,
  id: string,
  { runner, full }: MachineView,
): string {
  if (!runner) return "no runner is there to start it (ofs start)";
  if (runner === "stopping")
    return "the runner is stopping: the next one starts it (ofs start)";
  const first = turn !== undefined && !("other" in turn) && turn.lane.id === id;
  if (load.total === 0) return NO_SLOT_LEFT;
  if (freeOf(load) <= 0) {
    const kept = load.total - usedOf(load);
    const rest =
      kept > 0 ? "every slot but those kept for repairs" : "every slot";
    return `${rest} is taken${first ? "; it gets the next free one" : ""}`;
  }
  if (full) return "every slot it shares with other factories is taken";
  if (first || turn === undefined) return "it is starting";
  return "other" in turn
    ? `${turn.other} go first`
    : `the lane ${turn.lane.name ?? "of the queue"} goes first`;
}

/** The queue as it is when it and its lanes are resumed; what is paused by itself stays so. */
const resumed = (queue: Queue): Queue => ({
  ...queue,
  paused: false,
  lanes: queue.lanes.map((lane) => ({ ...lane, paused: false })),
});

/** What a lane runs, and which task comes next. */
export function laneRuns(
  { queue, facts, load }: { queue: Queue; facts: Facts; load: Load },
  { id, runs, running, slots, ready, started }: QueueLane,
  { tasks }: Pick<Lane, "tasks">,
  machine: MachineView,
): LaneRuns {
  const lane = { running: runs, lent: Math.max(0, running - slots) };
  const [first] = ready;
  if (first !== undefined) {
    const isStarted = started.length > 0;
    const key = isStarted
      ? (tasks.find((one) => queue.tasks.get(one)?.taskId === first) ?? null)
      : first;
    const why = slotText(load, nextAfter(load), id, machine);
    const task = isStarted ? first : null;
    return { ...lane, next: { key, task, ready: true, why } };
  }
  // A pause leaves the next one where it was.
  const open = resumed(queue);
  const key =
    tasks.find(
      (one) => whyNotStart(open, facts, one, machine.held).is === "ready",
    ) ?? tasks.find((one) => queue.tasks.get(one)?.state === "queued");
  if (key === undefined) return { ...lane, next: null };
  const why = whyNotText(whyNotStart(queue, facts, key, machine.held)) ?? "";
  return { ...lane, next: { key, task: null, ready: false, why } };
}
