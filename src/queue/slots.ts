/**
 * The slots of a factory: those kept for other work and those of the lanes always add up to the
 * factory's number, and tasks keep at least one. Which task gets a free one is in `choose.ts`.
 */
import {
  type Lane,
  type Queue,
  QueueError,
  type Reserved,
  taskSlots,
} from "./model.js";

/** `count` whole slots in the ratio of `weights`, as close as whole slots allow. */
function split(count: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((all, one) => all + one, 0);
  const exact = weights.map((one) =>
    sum === 0 ? count / weights.length : (count * one) / sum,
  );
  const slots = exact.map(Math.floor);
  const left = count - slots.reduce((all, one) => all + one, 0);
  const next = exact
    .map((one, at) => ({ at, rest: one - Math.floor(one) }))
    .toSorted((a, b) => b.rest - a.rest || a.at - b.at)
    .slice(0, left);
  for (const { at } of next) slots[at] = (slots[at] ?? 0) + 1;
  return slots;
}

const givenOf = ({ given, slots }: Lane): number => given ?? slots;

/** The lanes were divided anew: what each has now is what it was given. */
export function settleSlots(queue: Queue): void {
  for (const lane of queue.lanes) lane.given = null;
}

/** Gives the lanes but `kept` the slots that are left, in the ratio they were given. */
export function share(queue: Queue, kept?: Lane): void {
  const others = queue.lanes.filter((lane) => lane !== kept);
  const slots = split(
    taskSlots(queue) - (kept?.slots ?? 0),
    others.map(givenOf),
  );
  for (const [at, lane] of others.entries()) {
    const given = givenOf(lane);
    lane.slots = slots[at] ?? 0;
    // Kept, so that the lanes have the same slots again once the number is what it was.
    lane.given = given === lane.slots ? null : given;
  }
}

function whole(count: number, least: number): void {
  if (!Number.isSafeInteger(count) || count < least)
    throw new QueueError(`slots are a whole number of at least ${least}`);
}

/**
 * Gives a factory without a number of its own the one the machine's config has for it now. The lanes
 * keep their ratio.
 */
export function followConfig(queue: Queue, configured: number): void {
  if (!queue.own) queue.total = configured;
  const sum = queue.lanes.reduce((all, lane) => all + lane.slots, 0);
  if (sum !== taskSlots(queue)) share(queue);
}

/**
 * Sets the factory's number, or how many of it are kept for other work; the lanes keep their ratio.
 * Either makes the number the factory's own: slots cannot be kept in what other factories use too.
 */
export function setSlots(
  queue: Queue,
  what: "total" | Reserved,
  count: number,
): void {
  whole(count, what === "total" ? 1 : 0);
  queue[what] = count;
  queue.own = true;
  if (taskSlots(queue) < 1)
    throw new QueueError(
      `tasks keep at least one slot: the factory would have ${queue.total}, and ${queue.total - taskSlots(queue)} of them would be kept for other work`,
    );
  share(queue);
}

/** Gives a lane so many slots; the others give or take by their ratio. */
export function setLaneSlots(queue: Queue, lane: Lane, count: number): void {
  whole(count, 0);
  const all = taskSlots(queue);
  if (count > all) throw new QueueError(`the lanes have ${all} slots together`);
  if (queue.lanes.length === 1 && count !== all)
    throw new QueueError(
      `it is the only lane, so it has all ${all} slots of the tasks`,
    );
  lane.slots = count;
  share(queue, lane);
  settleSlots(queue);
}

/** Gives `lane` so many of the slots it has together with `other`, which keeps the rest. */
export function tradeSlots(
  queue: Queue,
  lane: Lane,
  other: Lane,
  count: number,
): void {
  whole(count, 0);
  if (lane === other)
    throw new QueueError("a lane gives slots to another lane, not to itself");
  const both = lane.slots + other.slots;
  if (count > both)
    throw new QueueError(
      `${lane.name} and ${other.name} have ${both} slots together`,
    );
  lane.slots = count;
  other.slots = both - count;
  settleSlots(queue);
}

/** What a new lane takes from the lane with the most: one slot, unless that has only one. */
export function slotForNewLane(queue: Queue): number {
  const most = queue.lanes.reduce((a, b) => (b.slots > a.slots ? b : a));
  settleSlots(queue);
  if (most.slots <= 1) return 0;
  most.slots -= 1;
  return 1;
}
