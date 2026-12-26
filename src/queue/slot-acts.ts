/** Setting the slots of a factory and of its lanes, as `ofs queue` and the control room do. */
import { type Done, laneNamed, type Writer } from "./edits.js";
import { type Queue, QueueError, type Reserved } from "./model.js";
import { setLaneSlots, setSlots, tradeSlots } from "./slots.js";

/** Sets the factory's number, which is a person's to set, or how many of it are kept for other work. */
export function giveSlots(
  queue: Queue,
  { session }: Pick<Writer, "session">,
  what: "total" | Reserved,
  slots: number,
): Done {
  if (what === "total" && session !== undefined)
    throw new QueueError(
      "how many tasks run at once is for a person to set, because it decides what the machine and the agents' plans are used for at one time; the slots kept for other work and those of the lanes are open to an agent",
    );
  const { own, total } = queue;
  setSlots(queue, what, slots);
  const summary = `set the slots of ${what} to ${slots}`;
  if (own || what === "total") return { summary };
  const note = `the factory has a number of slots of its own from now on, ${total}, and no longer shares limits.parallelRuns with other factories`;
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
