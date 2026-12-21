/**
 * The record of a target sync (`x-ofs.deliver.sync`, docs/delivery.md): before a delivering
 * stage's checks run, the runtime brings the task's branch up to date with the branch the pull
 * request targets. One `deliver.synced` event per sync, whatever came of it.
 */

/**
 * What came of a sync:
 *
 * - `current`: the task's branch already holds the target's head; nothing was merged;
 * - `merged`: the runtime merged the target into the task's branch, and the checks run on that
 *   merge commit;
 * - `conflict`: the merge conflicts; it was abandoned and the work goes back through `rework`;
 * - `failed`: the sync did not happen (no network, no remote, no target branch, a merge git
 *   refused for another reason); the delivery goes on as it would without the setting;
 * - `skipped`: the task is on top of another task, whose branch its pull request targets.
 */
type SyncOutcome = "current" | "merged" | "conflict" | "failed" | "skipped";

/** Most file names an event lists; the count beside the list says how many there were. */
export const SYNC_FILES_MAX = 50;

export interface DeliverSyncedPayload {
  visit: number;
  attempt: number;
  outcome: SyncOutcome;
  /** The pull request's target branch, when the sync got as far as knowing it. */
  base?: string;
  /** The remote's name in the checkout. */
  remote?: string;
  /** The task's commit before the sync: the commit the review saw. */
  head: string;
  /** The target's head, as fetched (`current`, `merged`, `conflict`). */
  target?: string;
  /** The merge commit the runtime made (`merged`): the commit the checks run on and the push is pinned to. */
  merged?: string;
  /**
   * Files the task changed that the target changed too since the two parted, merged by git
   * without a conflict (`merged`). Empty: the merge brought in nothing the task touches.
   */
  overlap?: string[];
  /** How many files overlapped, when more than the list holds. */
  overlapCount?: number;
  /** The files git could not merge (`conflict`). */
  conflicts?: string[];
  conflictCount?: number;
  /** Why the sync did not happen (`failed`, `skipped`): one sentence, no credential, no URL. */
  reason?: string;
  /** How long the fetch took. */
  fetchMs?: number;
  /** How long the whole sync took: the fetch, the merge and the reads around them. */
  durationMs: number;
  /**
   * `true` when an earlier process had made a merge commit and died before recording it: that
   * commit was set aside and the fetch and the merge were done again.
   */
  again?: true;
}

/**
 * One target sync in `ofs show <task> --times` (`taskSyncTimes`): a sync is a step of the
 * runtime, not a check and not a command, so its time is part of the runtime's own time in the
 * table; an entry says how much of that it was.
 */
export interface SyncTime {
  eventId: string;
  stage: string;
  visit: number;
  attempt: number;
  outcome: SyncOutcome;
  base?: string | undefined;
  target?: string | undefined;
  merged?: string | undefined;
  fetchMs?: number | undefined;
  durationMs: number;
}

/** The payloads of the sync's event (part of `PayloadMap`). */
export interface SyncPayloadMap {
  "deliver.synced": DeliverSyncedPayload;
}
