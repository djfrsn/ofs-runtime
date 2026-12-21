/**
 * What a task's log says about its target syncs (`deliver.synced`, docs/delivery.md): whether a
 * stage's attempt has synced, which commit its checks expect, and the words `ofs log` and the
 * pull request's test plan give a sync. Read from the log alone, never from the worktree. The
 * target the task's own change is measured from, and the times of the syncs, are read in
 * `state.ts`, which a read command loads already.
 */
import { z } from "zod";
import type { EventOf, OfsEvent } from "../exec/events.js";
import { escapeAsLine } from "./escape.js";
import { DELIVER_SUMMARY_MAX } from "./settings.js";
import type { DeliverSyncedPayload } from "./sync-types.js";

type Synced = EventOf<"deliver.synced">;

function syncs(events: readonly OfsEvent[]): Synced[] {
  return events.filter((e): e is Synced => e.type === "deliver.synced");
}

/** Whether this attempt of the stage's visit has synced: the step is done, whatever came of it. */
export function syncRecorded(
  events: readonly OfsEvent[],
  at: { stage: string; visit: number; attempt: number },
): boolean {
  return syncs(events).some(
    (e) =>
      e.stage === at.stage &&
      e.payload.visit === at.visit &&
      e.payload.attempt === at.attempt,
  );
}

/**
 * The commit the delivery checks of a stage's visit expect: the newest merge the runtime made in
 * that visit, else the commit the stage started at.
 */
export function expectedCandidate(
  events: readonly OfsEvent[],
  at: { stage: string; visit: number },
  started: string,
): string {
  const merged = syncs(events).findLast(
    (e) =>
      e.stage === at.stage &&
      e.payload.visit === at.visit &&
      e.payload.merged !== undefined,
  );
  return merged?.payload.merged ?? started;
}

const short = (sha: string | undefined) => (sha ?? "?").slice(0, 12);

/** File names as a line shows them, with how many were left out. */
function files(names: readonly string[] = [], count?: number): string {
  const more = (count ?? names.length) - names.length;
  return `${names.join(", ")}${more > 0 ? ` and ${more} more` : ""}`;
}

/** The line of one sync in `ofs log`. */
export function describeSync(p: DeliverSyncedPayload): string {
  const fetch = p.fetchMs === undefined ? "" : `, fetch ${p.fetchMs} ms`;
  const again = p.again
    ? "; a merge an earlier process left unrecorded was set aside first"
    : "";
  const target = `${p.base ?? "the target"} (${short(p.target)})`;
  switch (p.outcome) {
    case "current":
      return `target synced: ${short(p.head)} already holds ${target}; nothing merged${fetch}${again}`;
    case "merged": {
      const overlap =
        (p.overlap ?? []).length === 0
          ? "the merge brought in no file the task changed"
          : `files both sides changed, merged by git without a conflict: ${files(p.overlap, p.overlapCount)}`;
      return `target synced: merged ${target} into ${short(p.head)} as ${short(p.merged)}; ${overlap}${fetch}${again}`;
    }
    case "conflict":
      return `target sync conflicts: merging ${target} into ${short(p.head)} conflicts in ${files(p.conflicts, p.conflictCount)}; the merge was abandoned and the work goes back through rework${fetch}${again}`;
    case "failed":
      return `target not synced: ${p.reason ?? "no reason recorded"}; the delivery goes on without it${fetch}${again}`;
    case "skipped":
      return `target not synced: ${p.reason ?? "no reason recorded"}`;
  }
}

/** A file name is an agent's text, and git's message may quote one: both are escaped. */
const line = (text: string) => escapeAsLine(text, DELIVER_SUMMARY_MAX);

/** The fields of a `deliver.synced` the test plan reads; a pending event fits it too. */
const SyncedPlan = z.object({
  outcome: z.string(),
  base: z.string().optional(),
  head: z.string(),
  target: z.string().optional(),
  merged: z.string().optional(),
  overlap: z.array(z.string()).optional(),
  overlapCount: z.number().optional(),
  reason: z.string().optional(),
});

/**
 * The test plan's line for the sync of the delivered commit: ticked when the branch held the
 * target's head or the runtime merged it without touching a file the task changed, left for a
 * person when git merged files both sides changed, and unticked when the sync did not happen.
 */
export function syncPlanLine(
  events: readonly { type: string; payload: unknown }[],
  deliveredCommit: string,
): { done: boolean; text: string } | undefined {
  const last = events.findLast((e) => e.type === "deliver.synced");
  const parsed = SyncedPlan.safeParse(last?.payload);
  if (!parsed.success) return undefined;
  const p = parsed.data;
  const target = `${p.base ?? "the target branch"} (${short(p.target)})`;
  if (p.outcome === "current" && p.head === deliveredCommit)
    return { done: true, text: `up to date with ${target}: nothing to merge` };
  if (p.outcome === "merged" && p.merged === deliveredCommit) {
    const what = `${target} merged by the runtime into the reviewed commit ${short(p.head)}; the checks ran on the merge`;
    return (p.overlap ?? []).length === 0
      ? { done: true, text: `${what}, which changed no file the task changed` }
      : {
          done: false,
          text: `${what} — left for a person: git merged files both sides changed without a conflict, read them in the merge: ${line(files(p.overlap, p.overlapCount))}`,
        };
  }
  if (p.outcome === "failed" && p.head === deliveredCommit)
    return {
      done: false,
      text: `not brought up to date with its target branch: ${line(p.reason ?? "no reason recorded")}`,
    };
  return undefined;
}
