/**
 * Which work of a factory gets its next free slot (docs/queue.md, "Which task starts"): a pure
 * function of what runs and what is ready. A task that goes first, such as one whose gate was
 * answered, was served before this is asked.
 */
import { type Reserved, RESERVED } from "./model.js";

export interface LaneLoad {
  /** `null`: the pool. */
  name: string | null;
  id: string;
  slots: number;
  /** Its tasks that hold a slot. */
  running: number;
  /** What could start now, in its order. */
  ready: readonly string[];
  /** Since when it is owed a slot, as far as that was seen. */
  since?: number | undefined;
}

export interface Load {
  /** The factory's number. */
  total: number;
  /** Kept for other work, out of that number. */
  reserved: Record<Reserved, number>;
  running: Record<Reserved, number>;
  /** How many of each could start. */
  ready: Record<Reserved, number>;
  lanes: readonly LaneLoad[];
}

/**
 * Why the lane got the slot. `owed`: it ran fewer tasks than its slots. `lent`: no lane was owed one.
 * `reserved`: lent as well, and it is a slot kept for other work that did not use it.
 */
type Why = "owed" | "lent" | "reserved";
/** What put it before the other lanes: no other had a ready task, or what decided between them. */
type By = "alone" | "longest" | "least" | "place";

export interface LaneTurn {
  lane: LaneLoad;
  why: Why;
  by: By;
}

export type Turn = LaneTurn | { other: Reserved };

const sum = (numbers: readonly number[]): number =>
  numbers.reduce((all, one) => all + one, 0);

/** The slots in use. */
export const usedOf = ({ running, lanes }: Load): number =>
  sum([
    ...RESERVED.map((kind) => running[kind]),
    ...lanes.map((lane) => lane.running),
  ]);

/** The free slots that may be given to anything but a repair: those kept for repairs stay free. */
export const freeOf = (load: Load): number =>
  load.total -
  usedOf(load) -
  Math.max(0, load.reserved.repairs - load.running.repairs);

export const isOwed = ({ running, slots, ready }: LaneLoad): boolean =>
  running < slots && ready.length > 0;

/** How much of its slots a lane uses. One with none is used up by its first task. */
const useOf = ({ running, slots }: LaneLoad): number =>
  slots === 0 ? (running === 0 ? 0 : Infinity) : running / slots;

/** What puts `a` before `b`, when something but their place among the lanes does. */
function between(a: LaneLoad, b: LaneLoad, owed: boolean): [number, By] {
  const waited = owed ? (a.since ?? Infinity) - (b.since ?? Infinity) : 0;
  if (waited !== 0 && !Number.isNaN(waited)) return [waited, "longest"];
  const [ofA, ofB] = [useOf(a), useOf(b)];
  if (ofA !== ofB) return [ofA < ofB ? -1 : 1, "least"];
  // Both are spare only, or alike: the one that runs fewer.
  if (a.running !== b.running) return [a.running - b.running, "least"];
  return [0, "place"];
}

/** The lane whose turn it is, whether a slot is free or not; undefined when none has a ready task. */
function laneTurn(load: Load): LaneTurn | undefined {
  const owedOnes = load.lanes.filter(isOwed);
  const owed = owedOnes.length > 0;
  const [lane, next] = (
    owed ? owedOnes : load.lanes.filter(({ ready }) => ready.length > 0)
  ).toSorted((a, b) => between(a, b, owed)[0]);
  if (lane === undefined) return undefined;
  const by = next === undefined ? "alone" : between(lane, next, owed)[1];
  if (owed) return { lane, why: "owed", by };
  const forTasks = load.total - sum(Object.values(load.reserved));
  const tasks = sum(load.lanes.map(({ running }) => running));
  return { lane, why: tasks < forTasks ? "lent" : "reserved", by };
}

/** Who gets a slot now; undefined when none is free, or nothing that is ready may have it. */
export function nextTurn(load: Load): Turn | undefined {
  const { total, ready, reserved, running } = load;
  if (ready.repairs > 0 && usedOf(load) < total) return { other: "repairs" };
  if (freeOf(load) <= 0) return undefined;
  const others = (["automations", "benchmarks"] as const).filter(
    (kind) => ready[kind] > 0,
  );
  const below = others.find((kind) => running[kind] < reserved[kind]);
  if (below !== undefined) return { other: below };
  const lane = laneTurn(load);
  if (lane !== undefined) return lane;
  const [last] = others;
  return last === undefined ? undefined : { other: last };
}

/** Who gets a slot now, or the next one that frees when none is free; undefined: nothing is ready. */
export function nextAfter(load: Load): Turn | undefined {
  const short = 1 - freeOf(load);
  return nextTurn(short <= 0 ? load : { ...load, total: load.total + short });
}

/** Since when each lane is owed a slot: what was known stays while the lane still is. */
export const owedSince = (
  lanes: readonly LaneLoad[],
  now: number,
): Map<string, number> =>
  new Map(lanes.filter(isOwed).map(({ id, since }) => [id, since ?? now]));
