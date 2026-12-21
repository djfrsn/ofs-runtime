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
import type { DeliverProblem } from "../deliver/target.js";
import { expectedCandidate, syncRecorded } from "../deliver/sync-log.js";
import type { SyncResult } from "../deliver/sync.js";
import type { DeliverSyncedPayload } from "../deliver/sync-types.js";
import type { OfsEvent } from "./events.js";

/**
 * How many merges one attempt makes at most: the first, and the ones made when the target moved
 * while the checks ran. A target that moves again past it rejects the attempt — no merge is made
 * and nothing is pushed — and the next attempt syncs again (docs/delivery.md, decision D-sync-5).
 */
export const SYNC_ROUNDS_MAX = 3;

/**
 * Where a sync sends the work:
 *
 * - `on`: nothing to record; the delivery goes on (a last look that found the target the attempt
 *   recorded last for that base, in place);
 * - `record`: record the event and go on in the same step (any other last look that lets the
 *   delivery go on: a target in place that no event of the attempt names yet, or a failed fetch);
 * - `checks`: record the event in a step of its own and run the checks from the first;
 * - `rework`: the branch cannot land as it is (`conflict`, `refused`);
 * - `reject`: the attempt is rejected and nothing is pushed (`blocked`), with the reason.
 */
type SyncRoute =
  | { to: "on" | "record" | "checks" | "rework" }
  | { to: "reject"; reason: string };

/**
 * The route of a sync, from its outcome, whether it is the last look, and the syncs the attempt
 * recorded before it (`earlier`, oldest first). A last look that found its target in place goes
 * on without an event only when the newest earlier sync of the same base names that very target.
 */
export function syncRoute(
  p: DeliverSyncedPayload,
  earlier: readonly DeliverSyncedPayload[],
): SyncRoute {
  const last = p.recheck === true;
  switch (p.outcome) {
    case "current":
      if (!last) return { to: "checks" };
      return { to: confirmed(p, earlier) ? "on" : "record" };
    case "failed":
      return { to: last ? "record" : "checks" };
    case "conflict":
    case "refused":
      return { to: "rework" };
    case "blocked":
      return {
        to: "reject",
        reason: `the target branch could not be merged, so the commit is not pushed: ${p.reason ?? "no reason recorded"}`,
      };
    case "merged":
      return { to: "checks" };
  }
}

/** Whether the attempt's newest earlier sync of the same base found the same target in place. */
function confirmed(
  p: DeliverSyncedPayload,
  earlier: readonly DeliverSyncedPayload[],
): boolean {
  const before = earlier.findLast((e) => e.base === p.base);
  return (
    (before?.outcome === "current" || before?.outcome === "merged") &&
    before.target === p.target
  );
}

/**
 * A merge past the bound is not made: a last look that would make merge number
 * `SYNC_ROUNDS_MAX + 1` of the attempt is recorded as `blocked`, with no merge commit in it, so
 * nothing later moves the branch to it; the attempt is rejected and the next one syncs again.
 */
export function capped(
  p: DeliverSyncedPayload,
  earlier: readonly DeliverSyncedPayload[],
): DeliverSyncedPayload {
  const made = earlier.filter((e) => e.merged !== undefined).length;
  if (p.outcome !== "merged" || p.recheck !== true || made < SYNC_ROUNDS_MAX)
    return p;
  const blocked: DeliverSyncedPayload = {
    ...p,
    outcome: "blocked",
    reason: `the target moved again while the delivery checks ran, and the runtime made ${made} merges in this attempt already, the most it makes; the next attempt merges the target and checks again`,
  };
  delete blocked.merged;
  delete blocked.overlap;
  delete blocked.overlapCount;
  return blocked;
}

/**
 * The problem a last look holds the push back with when it sends the work elsewhere. The executor
 * commits the look's own step instead, so no `deliver.failed` with it is ever recorded.
 */
export const TARGET_MOVED: DeliverProblem = {
  cause: "target-moved",
  reason:
    "the last look at the target before the push sent the work back to the checks, to rework, or rejected the attempt; nothing was pushed",
};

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
 * Whether the stage looks at its target once more just before the push, after the checks, the
 * evidence and the documents: whenever it syncs, however many merges the attempt made.
 */
export function lastLookDue(spec: DeliverSpec | undefined): boolean {
  return spec?.sync === true && spec.rework !== undefined;
}

/**
 * The repair when git refused to put the merge in the worktree, as it does when the merge would
 * overwrite a file git does not track there (an ignored or untracked file the target starts to
 * track): the branch is not moved, and the names of such files, when the runtime can name them,
 * go, quoted, into the untrusted part of the repair.
 */
export function inTheWayRepair(paths: readonly string[]): SyncRepair {
  const which =
    paths.length > 0
      ? "files in the task's worktree that git does not track (ignored or untracked files), listed below as JSON strings"
      : "files in the task's worktree that git does not track (ignored or untracked files); `git merge --ff-only --no-overwrite-ignore <merge>` names them";
  return {
    reason: `Merging the target branch would overwrite ${which}. The runtime moved nothing. Remove or move those files if they are not needed, or say in the stage's outputs why they are`,
    details: paths.map((f) => JSON.stringify(f)).join("\n"),
  };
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
