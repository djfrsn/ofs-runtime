/**
 * The executor's side of the target sync (`x-ofs.deliver.sync`, docs/delivery.md): when a sync is
 * due, which commit a delivering stage's checks expect, and the repair a conflict asks for. Kept
 * out of `executor.ts` so that file does not grow.
 *
 * A sync is a step of its own: its event is committed with the position, and only then is the
 * branch moved to the merge it names (`advanceToMerge`), before the first check. A restart before
 * the event repeats the fetch and the merge, which changed nothing yet; a restart after it repeats
 * the move, which is done again or is nothing, and the checks.
 */
import { PULL_REQUEST_OUTPUT } from "../deliver/outputs.js";
import type { DeliverSpec } from "../deliver/settings.js";
import { taskDelivery } from "../deliver/state.js";
import type { DeliverProblem } from "../deliver/target.js";
import { expectedCandidate, syncRecorded } from "../deliver/sync-log.js";
import type { SyncResult } from "../deliver/sync.js";
import {
  SYNC_FILES_MAX,
  type DeliverSyncedPayload,
} from "../deliver/sync-types.js";
import type { DeliveryReturn } from "./visit-limit-types.js";
import { z } from "zod";
import type { Json, JsonObject } from "../model/types.js";
import type { OfsEvent } from "./events.js";

/**
 * How many merges one attempt makes at most: the first, and the ones made when the target moved
 * while the checks ran. A target that moves again past it rejects the attempt — no merge is made
 * and nothing is pushed — and the next attempt syncs again (docs/delivery.md, decision 413).
 */
export const SYNC_ROUNDS_MAX = 3;

/**
 * Where a sync sends the work:
 *
 * - `on`: nothing to record; the delivery goes on (a last look that found in place the base and
 *   target the attempt's newest sync named);
 * - `record`: record the event and go on in the same step (a last look whose fetch failed);
 * - `checks`: record the event in a step of its own and run the checks from the first (a merge,
 *   a sync before the checks, a last look that found in place a base or target the attempt's
 *   newest sync did not name);
 * - `rework`: the branch cannot land as it is (`conflict`, `refused`);
 * - `reject`: the attempt is rejected and nothing is pushed (`blocked`), with the reason.
 */
type SyncRoute =
  | { to: "on" | "record" | "checks" | "rework" }
  | { to: "reject"; reason: string };

/**
 * The route of a sync, from its outcome, whether it is the last look, and the syncs the attempt
 * recorded before it (`earlier`, oldest first). A last look that found its target in place goes
 * on without an event only when the newest earlier sync names that very base and target.
 */
export function syncRoute(
  p: DeliverSyncedPayload,
  earlier: readonly DeliverSyncedPayload[],
): SyncRoute {
  const last = p.recheck === true;
  switch (p.outcome) {
    case "current":
      // A last look that names a base or target no sync of the attempt named reruns the checks:
      // they ran with a base of the task's own change (`OFS_TASK_BASE`) measured from another one.
      return { to: last && confirmed(p, earlier) ? "on" : "checks" };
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

/**
 * Whether the attempt's newest earlier sync, whatever its base, found this very base and target
 * in place. Only then is the look left out of the log: the newest sync in the log always names the
 * base and the target the delivered commit was last looked at with, which is what the task's own
 * change is measured from (`syncedTarget`).
 */
function confirmed(
  p: DeliverSyncedPayload,
  earlier: readonly DeliverSyncedPayload[],
): boolean {
  const before = earlier.at(-1);
  return (
    (before?.outcome === "current" || before?.outcome === "merged") &&
    before.base === p.base &&
    before.target === p.target
  );
}

/** Whether a sync sends the checks round: a merge, or a last look the attempt had not named. */
function rerun(
  p: DeliverSyncedPayload,
  earlier: readonly DeliverSyncedPayload[],
): boolean {
  if (p.outcome === "merged") return true;
  return (
    p.outcome === "current" && p.recheck === true && !confirmed(p, earlier)
  );
}

/**
 * A round of checks past the bound is not run: a last look that would send the checks round for
 * the `SYNC_ROUNDS_MAX + 1`th time in the attempt (a merge, or a base or target in place that the
 * attempt had not named) is recorded as `blocked`, with no merge commit in it, so nothing later
 * moves the branch to it; the attempt is rejected and the next one syncs again.
 */
export function capped(
  p: DeliverSyncedPayload,
  earlier: readonly DeliverSyncedPayload[],
): DeliverSyncedPayload {
  const rounds = earlier.filter((e, i) => rerun(e, earlier.slice(0, i))).length;
  if (p.recheck !== true || !rerun(p, earlier) || rounds < SYNC_ROUNDS_MAX)
    return p;
  const blocked: DeliverSyncedPayload = {
    ...p,
    outcome: "blocked",
    reason: `the target moved again while the delivery checks ran, and the runtime ran the checks for ${rounds} syncs in this attempt already, the most it runs them; the next attempt syncs and checks again`,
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
 * track): the branch is not moved, and the names of those files go, quoted, into the untrusted
 * part of the repair. A refusal for any other reason is no matter for the implementer: the
 * attempt is rejected instead (`advanceToMerge`).
 */
export function inTheWayRepair(paths: readonly string[]): SyncRepair {
  return {
    reason: `Merging the target branch would overwrite files in the task's worktree that git does not track (ignored or untracked files), listed below as JSON strings. The runtime moved nothing. Remove or move those files if they are not needed, or say in the stage's outputs why they are`,
    details: paths.map((f) => JSON.stringify(f)).join("\n"),
    moved: true,
    sentBack: withFiles(
      "merging the target branch would overwrite files in the task's worktree that git does not track",
      paths,
    ),
  };
}

/** A return with the files that caused it, as many as an event lists. */
function withFiles(reason: string, paths: readonly string[]): DeliveryReturn {
  const sentBack: DeliveryReturn = {
    reason,
    files: paths.slice(0, SYNC_FILES_MAX),
  };
  if (paths.length > SYNC_FILES_MAX) sentBack.fileCount = paths.length;
  return sentBack;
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
  /** Only the target caused it: it moved, and conflicts with the work (`target-round.ts`). */
  moved: boolean;
  /** The same for a person, at the gate at a visit limit. */
  sentBack: DeliveryReturn;
}

/**
 * The repair of a sync that cannot be merged, for the rework visit: the target's commit and how
 * to merge it in the instruction, and the file names — text of the repository, which can hold any
 * character — one per line, quoted, in the part of the repair that is the untrusted output. Every
 * conflicted file is listed there, not only the ones the event holds. Who concludes the merge
 * follows the factory: the runtime's commit of the stage's work, or — with `x-ofs.defaults.commit:
 * off` — the stage itself, or the merge would stay in progress and the target would never land.
 */
export function syncRepair(
  result: Pick<SyncResult, "payload" | "conflicts">,
  runtimeCommits: boolean,
): SyncRepair {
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
      // Two branches that share no history: another round of the same kind would not change it.
      moved: false,
      sentBack: {
        reason: `the target branch ${base}, at ${target}, could not be merged: ${p.reason ?? "git refused"}`,
      },
    };
  const n = result.conflicts.length;
  const conclude = runtimeCommits
    ? "the runtime's commit of the stage's work concludes the merge"
    : "then conclude the merge yourself (`git commit --no-edit`): this factory does not commit a stage's work";
  return {
    reason: `The target branch ${base} is at ${target}, and merging it into the task's branch conflicts in ${n} ${n === 1 ? "file" : "files"}, listed below as JSON strings. ${how} and resolve the conflicts; ${conclude}. ${keep}`,
    details: result.conflicts.map((f) => JSON.stringify(f)).join("\n"),
    moved: true,
    sentBack: withFiles(
      `the target branch ${base} is at ${target}, and merging it into the task's branch conflicts in ${n} ${n === 1 ? "file" : "files"}`,
      result.conflicts,
    ),
  };
}

/**
 * The words a delivering stage delivers with again (`x-ofs.deliver.reuse`, docs/delivery.md):
 * its outputs of the visit before, without the pull request's address the runtime added, when the
 * worktree is at the commit the task's last delivery published. Then nothing of the change is new
 * to describe — what follows is at most a merge of the target — and no turn is made. Undefined
 * when the setting is off, nothing was delivered yet, or the commit is another one.
 */
export function keptWords(ask: {
  spec: DeliverSpec | undefined;
  /** A visit that repairs something describes it: its words are written again. */
  repair: unknown;
  /** A visit that answers with a text led to (`wordsBefore`) writes its words again too. */
  told?: boolean;
  events: readonly OfsEvent[];
  head: string | null;
  earlier: Json | undefined;
}): JsonObject | undefined {
  const { spec, head } = ask;
  if (spec?.reuse !== true || head === null) return undefined;
  if (ask.repair !== undefined || ask.told === true) return undefined;
  if (taskDelivery(ask.events)?.commit !== head) return undefined;
  const words = Words.safeParse(ask.earlier);
  if (!words.success) return undefined;
  const { [PULL_REQUEST_OUTPUT]: _address, ...kept } = words.data;
  return kept;
}

const Words = z.record(z.string(), z.json());

/** The checks phase of a stage that makes no turn, from the turn it would have made. */
export function checksOf(turn: { stage: string; visit: number }) {
  const requested: string[] = [];
  return {
    kind: "checks" as const,
    stage: turn.stage,
    visit: turn.visit,
    attempt: 1,
    requested,
    index: 0,
  };
}
