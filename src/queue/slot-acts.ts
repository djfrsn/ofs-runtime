/** Setting the slots of a factory and of its lanes, as `ofs queue` and the control room do. */
import type { SlotsBeside } from "../runtime/factory-slots.js";
import { type Done, laneNamed, type Writer } from "./edits.js";
import { type Queue, QueueError, type Reserved } from "./model.js";
import { setLaneSlots, setSlots, tradeSlots } from "./slots.js";

/** What is left of `limits.parallelRuns` for the factories that share it. */
function leftText(own: number, { limit, taken, sharing }: SlotsBeside): string {
  const names = sharing.join(", ");
  const left = limit - taken - own;
  if (sharing.length === 0)
    return "no other factory shares limits.parallelRuns";
  return left > 0
    ? `${left} of the ${limit} of limits.parallelRuns ${left === 1 ? "is" : "are"} left for ${names}`
    : `none of the ${limit} of limits.parallelRuns is left for ${names}, where nothing starts until this number is lowered or limits.parallelRuns raised`;
}

/** Refuses a number of the factory's own that, with those of the others, is more than the machine's. */
function assertRoom(count: number, { limit, taken }: SlotsBeside): void {
  const room = Math.max(0, limit - taken);
  if (count > room)
    throw new QueueError(
      `this machine runs ${limit} tasks at once at most (limits.parallelRuns in its config), and ${taken} of them are other factories' own, so this factory can have a number of ${room} at most, not ${count}: raise limits.parallelRuns, or lower the number of another factory`,
    );
}

/**
 * Sets the factory's number, or how many of it are kept for other work. The number is a person's to
 * set, and so is the first slot that is kept, which makes the number the factory's own.
 */
export function giveSlots(
  queue: Queue,
  { session }: Pick<Writer, "session">,
  {
    what,
    slots,
    beside,
  }: { what: "total" | Reserved; slots: number; beside: SlotsBeside },
): Done {
  if (what === "total" && session !== undefined)
    throw new QueueError(
      "how many tasks run at once is for a person to set, because it decides what the machine and the agents' plans are used for at one time; the slots kept for other work and those of the lanes are open to an agent",
    );
  const { own, total } = queue;
  if (!own && session !== undefined)
    throw new QueueError(
      `keeping slots for ${what} gives the factory a number of slots of its own, and how many tasks run at once is for a person to set: ask one to run ofs queue slots total, or this command; after that the slots kept for other work are open to an agent`,
    );
  // A number that is too high by now may be lowered step by step.
  if (what !== "total") {
    if (!own) assertRoom(Math.max(1, total), beside);
  } else if (!own || slots > total) assertRoom(slots, beside);
  setSlots(queue, what, slots);
  const summary = `set the slots of ${what} to ${slots}`;
  if (own && what !== "total") return { summary };
  const left = leftText(queue.total, beside);
  const note = own
    ? left
    : `the factory has a number of slots of its own from now on, ${queue.total}; ${left}`;
  return { summary, notes: [note] };
}

/**
 * Gives a lane so many slots. The other lanes give or take by their ratio, or `other` alone does.
 */
export function giveLaneSlots(
  queue: Queue,
  name: string,
  slots: number,
  other?: string,
): Done {
  const lane = laneNamed(queue, name);
  const summary = `set the slots of the lane ${lane.name} to ${slots}`;
  if (other === undefined) {
    setLaneSlots(queue, lane, slots);
    return { summary };
  }
  const beside = laneNamed(queue, other);
  tradeSlots(queue, lane, beside, slots);
  return {
    summary: `${summary}, and of ${beside.name} to ${beside.slots}`,
  };
}
