/**
 * The record of a target sync (`x-ofs.deliver.sync`, docs/delivery.md): before a delivering
 * stage's checks run, and again just before the push, the runtime brings the task's branch up to
 * date with the branch the pull request targets. One `deliver.synced` event per sync, except a
 * last look before the push that found the target where the checks saw it.
 */

/**
 * What came of a sync:
 *
 * - `current`: the task's branch already holds the target's head; nothing was merged;
 * - `merged`: the runtime made a merge commit of the reviewed commit and the target; the branch is
 *   moved to it before the checks, which run on it;
 * - `conflict`: git cannot merge the two without a person; nothing was changed, and the work goes
 *   back through `rework`;
 * - `refused`: git will not merge the two at all (they share no history); back through `rework`
 *   too, with the reason;
 * - `blocked`: the target was fetched and the branch does not hold it, but git could not make the
 *   merge (a git older than 2.38, a commit it could not write); the attempt is rejected, so no
 *   commit known to lack its target is published;
 * - `failed`: the sync did not happen (no network, no remote, no gh to read a parent's pull
 *   request); the delivery goes on as it would without the setting.
 */
type SyncOutcome =
  | "current"
  | "merged"
  | "conflict"
  | "refused"
  | "blocked"
  | "failed";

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
  /** The task's commit before the sync: the commit the review saw, or the last merge checked. */
  head: string;
  /** The target's head, as fetched (`current`, `merged`, `conflict`, `refused`). */
  target?: string;
  /** `true` when the target holds every commit of `head` already (`current`, `merged`). */
  held?: true;
  /** The merge commit the runtime made (`merged`): the commit the checks run on and the push is pinned to. */
  merged?: string;
  /**
   * Files the task changed that the target changed too since the two parted, merged by git
   * without a conflict (`merged`). Empty: the merge brought in nothing the task touches.
   */
  overlap?: string[];
  /** How many files overlapped, when more than the list holds. */
  overlapCount?: number;
  /**
   * `true` when git could not list the files one side or the other changed (`merged`): the
   * overlap is unknown, not empty, and the test plan leaves the merge for a person.
   */
  overlapUnread?: true;
  /** The files git could not merge (`conflict`). The repair lists every one of them. */
  conflicts?: string[];
  conflictCount?: number;
  /**
   * Why the sync did not happen or was refused (`failed`, `refused`): written by the runtime, never
   * git's own output, which can quote a remote's address.
   */
  reason?: string;
  /** How long the fetch took. */
  fetchMs?: number;
  /** How long the whole sync took: the fetch, the merge and the reads around them. */
  durationMs: number;
  /** `true` for the last look at the target, after the checks passed and before the push. */
  recheck?: true;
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
