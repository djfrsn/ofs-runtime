/**
 * A check of a delivering stage that is not run again (docs/delivery.md, "What is tried again"):
 * it passed on the commit that is delivered, and then the delivery failed at the forge. The next
 * try records that pass again, for the same commit, and goes on to the delivery.
 */
import { syncedTarget } from "../deliver/state.js";
import type { EventOf, OfsEvent } from "./events.js";

/**
 * The newest run of this check in the visit, when it passed, a delivery failed after it and the
 * target the work is measured from (`OFS_TASK_BASE`) is still the one it was given. The caller
 * compares its commit with the clean worktree it has now. A run beside changes that were in no
 * commit names none, and never counts.
 */
export function passedBefore(
  events: readonly OfsEvent[],
  at: { stage: string; visit: number; name: string; command: string },
): EventOf<"check.ran"> | undefined {
  const index = events.findLastIndex(
    (e) =>
      e.type === "check.ran" &&
      e.stage === at.stage &&
      e.payload.visit === at.visit &&
      e.payload.name === at.name,
  );
  const ran = events[index];
  if (ran?.type !== "check.ran") return undefined;
  if (!ran.payload.passed || ran.payload.command !== at.command)
    return undefined;
  const failed = events
    .slice(index)
    .some(
      ({ type }) =>
        type === "deliver.failed" || type === "deliver.stack_failed",
    );
  if (!failed) return undefined;
  if (syncedTarget(events.slice(0, index)) !== syncedTarget(events))
    return undefined;
  return ran.payload.checkedCommit === undefined ? undefined : ran;
}
