/**
 * The executor's side of the target sync (`x-ofs.deliver.sync`, docs/delivery.md): when a sync is
 * due, which commit a delivering stage's checks expect, and the repair a conflict asks for. Kept
 * out of `executor.ts` so that file does not grow.
 *
 * The sync is a step of its own: its event is committed with the position, before the first
 * check runs. A restart after that step repeats the check on the merge the event names; a restart
 * between the merge and its event finds a merge commit no event names, sets it aside and does the
 * fetch and the merge again (`syncTarget`).
 */
import type { DeliverSpec } from "../deliver/settings.js";
import { expectedCandidate, syncRecorded } from "../deliver/sync-log.js";
import type { DeliverSyncedPayload } from "../deliver/sync-types.js";
import type { OfsEvent } from "./events.js";

/** Where a delivering stage's checks are: the stage, its visit and attempt, the next check. */
interface ChecksAt {
  stage: string;
  visit: number;
  attempt: number;
  index: number;
}

/**
 * Whether the stage syncs before its checks run now: it asks for it beside `rework`, the first
 * check is next, and this attempt has no sync in the log yet.
 */
export function syncDue(
  spec: DeliverSpec | undefined,
  at: ChecksAt,
  events: readonly OfsEvent[],
): boolean {
  return (
    spec?.sync === true &&
    spec.rework !== undefined &&
    at.index === 0 &&
    !syncRecorded(events, at)
  );
}

/**
 * The commit a delivering stage's checks expect: the newest merge the runtime made in this visit,
 * else the commit the visit started at (`stage.started`). Undefined when the log holds no start
 * commit, which the checks refuse.
 */
export function deliveryHead(
  events: readonly OfsEvent[],
  at: { stage: string; visit: number },
): string | undefined {
  const started = events.findLast(
    (e) =>
      e.type === "stage.started" &&
      e.stage === at.stage &&
      e.payload.visit === at.visit,
  );
  if (started?.type !== "stage.started" || !started.payload.headCommit)
    return undefined;
  return expectedCandidate(events, at, started.payload.headCommit);
}

/**
 * The repair of a conflicted sync, for the rework visit: the target's commit, the files, and how
 * to merge. The target was fetched already, so the implementer merges the commit by its id.
 */
export function conflictRepair(p: DeliverSyncedPayload): string {
  const target = p.target ?? "?";
  const names = p.conflicts ?? [];
  const more = (p.conflictCount ?? names.length) - names.length;
  const files = `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
  return [
    `The target branch ${p.base ?? "?"} is at ${target}, and merging it into the task's branch conflicts in ${files}.`,
    "The runtime abandoned the merge and left the branch as it was.",
    `Merge that commit into the task's branch (\`git merge ${target}\`; it is fetched already) and resolve the conflicts; the stage's commit concludes the merge. Do not rebase: the commits a review has seen keep their ids`,
  ].join(" ");
}
