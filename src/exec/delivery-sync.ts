/**
 * The executor's side of the target sync (`x-ofs.deliver.sync`, docs/delivery.md): when a sync is
 * due, which commit a delivering stage's checks expect, and the repair a conflict asks for. Kept
 * out of `executor.ts` so that file does not grow.
 *
 * A sync is a step of its own: its event is committed with the position, and only then is the
 * branch moved to the merge it names (`advanceToMerge`), before the first check. A restart before
 * the event repeats the fetch and the merge, which changed nothing yet; a restart after it repeats
 * the move, which is a fast-forward or nothing, and the checks.
 */
import type { DeliverSpec } from "../deliver/settings.js";
import {
  expectedCandidate,
  syncCount,
  syncRecorded,
} from "../deliver/sync-log.js";
import type { SyncResult } from "../deliver/sync.js";
import type { OfsEvent } from "./events.js";

/**
 * How many syncs one attempt makes at most: the first, and the ones after the checks passed while
 * the target kept moving. Past it, the checked commit is delivered as it is (docs/delivery.md).
 */
export const SYNC_ROUNDS_MAX = 3;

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
 * Whether the stage looks at its target once more after its last check passed, before the commit
 * is delivered: it syncs, and this attempt has made fewer than `SYNC_ROUNDS_MAX` syncs.
 */
export function recheckDue(
  spec: DeliverSpec | undefined,
  at: Omit<ChecksAt, "index">,
  events: readonly OfsEvent[],
): boolean {
  return (
    spec?.sync === true &&
    spec.rework !== undefined &&
    syncCount(events, at) < SYNC_ROUNDS_MAX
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

/** The repair of a sync for `rework`: the instruction, and the untrusted text below it. */
interface SyncRepair {
  reason: string;
  details: string;
}

/**
 * The repair of a sync that cannot be merged, for the rework visit: the target's commit and how
 * to merge it in the instruction, and the file names — text of the repository, which can hold any
 * character — one per line, quoted, in the part of the repair that is the untrusted output. Every
 * conflicted file is listed there, not only the ones the event holds.
 */
export function syncRepair(result: SyncResult): SyncRepair {
  const p = result.payload;
  const target = p.target ?? "?";
  const base = p.base ?? "the target branch";
  const how = `Merge that commit into the task's branch (\`git merge ${target}\`; it is fetched already)`;
  const keep =
    "Do not rebase: the commits a review has seen keep their ids. The runtime changed nothing: the branch is as the review saw it.";
  if (p.outcome === "refused")
    return {
      reason: `The target branch ${base} is at ${target}, and the runtime could not merge it: ${p.reason ?? "git refused"}. ${how} if it can be, or say in the stage's outputs why it cannot. ${keep}`,
      details: "",
    };
  const n = result.conflicts.length;
  return {
    reason: `The target branch ${base} is at ${target}, and merging it into the task's branch conflicts in ${n} ${n === 1 ? "file" : "files"}, listed below as JSON strings. ${how} and resolve the conflicts; the stage's commit concludes the merge. ${keep}`,
    details: result.conflicts.map((f) => JSON.stringify(f)).join("\n"),
  };
}
