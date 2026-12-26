/** The run slots the trials of a benchmark run ask for in one look of the runner (`bench-live.ts`). */
import type { RunLimits } from "./factory-slots.js";
import type { SlotAsker, SlotRequest, WaitedSlot } from "./slots.js";

/** What the trials of a look ask for their places with. */
export interface Places {
  asker: SlotAsker;
  /** The trials that got none, by the key they asked with. */
  waits: Set<string>;
  limits: RunLimits;
  /** How many more trials the slots kept for benchmarks have room for; they go before the tasks. */
  kept?: number;
}

/** A slot, when there is one and, of those kept for benchmarks, when one of them is not used. */
export function placeFor(
  request: SlotRequest,
  places: Places,
): WaitedSlot | undefined {
  const { asker, kept } = places;
  if (kept === undefined) return asker.tryAcquire(request);
  if (kept <= 0) return undefined;
  const slot = asker.tryAcquire(request);
  if (slot === undefined) return undefined;
  places.kept = kept - 1;
  return {
    ...slot,
    // Given back in the same look when its group has no room for all.
    release: () => {
      places.kept = (places.kept ?? 0) + 1;
      slot.release();
    },
  };
}
