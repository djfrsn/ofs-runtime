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

/** How many syncs this attempt of the stage's visit has in the log. */
export function syncCount(
  events: readonly OfsEvent[],
  at: { stage: string; visit: number; attempt: number },
): number {
  return syncs(events).filter(
    (e) =>
      e.stage === at.stage &&
      e.payload.visit === at.visit &&
      e.payload.attempt === at.attempt,
  ).length;
}

/**
 * The newest merge the runtime made in a stage's visit: its first parent (`from`, the commit it
 * was made on) and the merge itself (`to`). The branch is moved from one to the other once the
 * event is in the log (`advanceToMerge`).
 */
export function newestMerge(
  events: readonly OfsEvent[],
  at: { stage: string; visit: number },
): { from: string; to: string } | undefined {
  const made = syncs(events).findLast(
    (e) =>
      e.stage === at.stage &&
      e.payload.visit === at.visit &&
      e.payload.merged !== undefined,
  );
  const to = made?.payload.merged;
  return made === undefined || to === undefined
    ? undefined
    : { from: made.payload.head, to };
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
  return newestMerge(events, at)?.to ?? started;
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
  const when = p.recheck ? " (the target moved while the checks ran)" : "";
  const target = `${p.base ?? "the target"} (${short(p.target)})`;
  switch (p.outcome) {
    case "current":
      return `target synced: ${short(p.head)} already holds ${target}; nothing merged${fetch}`;
    case "merged": {
      const overlap =
        (p.overlap ?? []).length === 0
          ? "the merge brought in no file the task changed"
          : `files both sides changed, merged by git without a conflict: ${files(p.overlap, p.overlapCount)}`;
      return `target synced${when}: merged ${target} into ${short(p.head)} as ${short(p.merged)}; ${overlap}${fetch}`;
    }
    case "conflict":
      return `target sync conflicts${when}: merging ${target} into ${short(p.head)} conflicts in ${files(p.conflicts, p.conflictCount)}; nothing was changed and the work goes back through rework${fetch}`;
    case "refused":
      return `target sync refused${when}: ${p.reason ?? "no reason recorded"}; the work goes back through rework${fetch}`;
    case "failed":
      return `target not synced: ${p.reason ?? "no reason recorded"}; the delivery goes on without it${fetch}`;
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

type Plan = z.infer<typeof SyncedPlan>;

const named = (p: Plan) =>
  `${p.base ?? "the target branch"} (${short(p.target)})`;

/** The line of the merge that made the delivered commit; an overlap stays left for a person. */
function mergeLine(p: Plan): { done: boolean; text: string } {
  const what = `${named(p)} merged by the runtime into ${short(p.head)}; the checks ran on the merge`;
  return (p.overlap ?? []).length === 0
    ? { done: true, text: `${what}, which changed no file the task changed` }
    : {
        done: false,
        text: `${what} — left for a person: git merged files both sides changed without a conflict, read them in the merge: ${line(files(p.overlap, p.overlapCount))}`,
      };
}

/**
 * The test plan's lines for the syncs of the delivered commit: the merge that made it, when the
 * runtime made it (ticked when it changed no file the task changed, left for a person when git
 * merged files both sides changed — whatever later attempts found, since the delivered commit
 * still holds that merge), and the last sync run on it: ticked when the branch held the target's
 * head, unticked when the sync did not happen.
 */
export function syncPlanLines(
  events: readonly { type: string; payload: unknown }[],
  deliveredCommit: string,
): { done: boolean; text: string }[] {
  const recorded = events.flatMap((e) => {
    if (e.type !== "deliver.synced") return [];
    const parsed = SyncedPlan.safeParse(e.payload);
    return parsed.success ? [parsed.data] : [];
  });
  const made = recorded.findLast(
    (p) => p.outcome === "merged" && p.merged === deliveredCommit,
  );
  const on = recorded.findLast((p) => p.head === deliveredCommit);
  const lines = made === undefined ? [] : [mergeLine(made)];
  if (on?.outcome === "current" && made === undefined)
    lines.push({
      done: true,
      text: `up to date with ${named(on)}: nothing to merge`,
    });
  if (on?.outcome === "failed")
    lines.push({
      done: false,
      text: `not brought up to date with its target branch: ${line(on.reason ?? "no reason recorded")}`,
    });
  return lines;
}
