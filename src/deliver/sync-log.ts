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
import { SYNC_FILES_MAX, type DeliverSyncedPayload } from "./sync-types.js";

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

/** The syncs of this attempt of the stage's visit, oldest first. */
export function attemptSyncs(
  events: readonly OfsEvent[],
  at: { stage: string; visit: number; attempt: number },
): DeliverSyncedPayload[] {
  return syncs(events)
    .filter(
      (e) =>
        e.stage === at.stage &&
        e.payload.visit === at.visit &&
        e.payload.attempt === at.attempt,
    )
    .map((e) => e.payload);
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

/**
 * A file name as a log line shows it: a JSON string, with every control character, line or
 * paragraph separator escaped, so a name of the repository can never start a line of its own.
 */
function quoted(name: string): string {
  return JSON.stringify(name).replace(
    /[\u007f-\u009f\u2028\u2029]/g,
    (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** File names as a log line shows them: quoted, with how many were left out. */
function quotedFiles(names: readonly string[] = [], count?: number): string {
  return files(names.map(quoted), count);
}

/** What a merge's log line says of the files both sides changed. */
function overlapText(p: DeliverSyncedPayload): string {
  if (p.overlapUnread)
    return "git could not list the files both sides changed: read the merge";
  return (p.overlap ?? []).length === 0
    ? "the merge brought in no file the task changed"
    : `files both sides changed, merged by git without a conflict: ${quotedFiles(p.overlap, p.overlapCount)}`;
}

/** The line of one sync in `ofs log`; the file names in it are quoted (`quoted`). */
export function describeSync(p: DeliverSyncedPayload): string {
  const fetch = p.fetchMs === undefined ? "" : `, fetch ${p.fetchMs} ms`;
  const when = p.recheck ? " (the last look before the push)" : "";
  const target = `${p.base ?? "the target"} (${short(p.target)})`;
  switch (p.outcome) {
    case "current":
      return `target synced${when}: ${short(p.head)} already holds ${target}; nothing merged${fetch}`;
    case "merged":
      return `target synced${when}: merged ${target} into ${short(p.head)} as ${short(p.merged)}; ${overlapText(p)}${fetch}`;
    case "conflict":
      return `target sync conflicts${when}: merging ${target} into ${short(p.head)} conflicts in ${quotedFiles(p.conflicts, p.conflictCount)}; nothing was changed and the work goes back through rework${fetch}`;
    case "refused":
      return `target sync refused${when}: ${p.reason ?? "no reason recorded"}; the work goes back through rework${fetch}`;
    case "blocked":
      return `target sync blocked${when}: ${p.reason ?? "no reason recorded"}; the attempt is rejected, nothing is pushed${fetch}`;
    case "failed":
      return `target not synced${when}: ${p.reason ?? "no reason recorded"}; the delivery goes on without it${fetch}`;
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
  overlapUnread: z.boolean().optional(),
  reason: z.string().optional(),
});

type Plan = z.infer<typeof SyncedPlan>;

const named = (p: Plan) =>
  `${p.base ?? "the target branch"} (${short(p.target)})`;

/** The commits a check ran on: the commits the task's branch was at, from the log. */
const CheckedOn = z.object({ checkedCommit: z.string() });

/**
 * The runtime's merges the delivered commit holds, oldest first: the merge that made it, the one
 * that made that merge's first parent and so on, and every other merge the task's branch was
 * moved to — a check ran on it — however many commits of the task came after it. The branch is
 * never rewritten (no rebase), so each of those is still in the delivered commit's history. A
 * merge the branch was never moved to is not.
 */
function heldMerges(
  events: readonly { type: string; payload: unknown }[],
  recorded: readonly Plan[],
  delivered: string,
): Plan[] {
  const held = new Set([delivered]);
  for (const e of events) {
    if (e.type !== "check.ran") continue;
    const ran = CheckedOn.safeParse(e.payload);
    if (ran.success) held.add(ran.data.checkedCommit);
  }
  for (const p of recorded.toReversed())
    if (p.merged !== undefined && held.has(p.merged)) held.add(p.head);
  return recorded.filter(
    (p) =>
      p.outcome === "merged" && p.merged !== undefined && held.has(p.merged),
  );
}

/**
 * The line of the runtime's merges the delivered commit holds: an overlap of any of them stays
 * left for a person, since the delivered commit still holds every one, and so does a merge whose
 * files git could not list.
 */
function mergeLine(merges: readonly Plan[]): { done: boolean; text: string } {
  const newest = merges.at(-1);
  const names = [...new Set(merges.flatMap((p) => p.overlap ?? []))];
  const counted = merges.some((p) => p.overlapCount !== undefined)
    ? merges.reduce((n, p) => n + (p.overlapCount ?? p.overlap?.length ?? 0), 0)
    : names.length;
  const many = merges.length > 1 ? ` in ${merges.length} merges` : "";
  const what = `${newest === undefined ? "the target branch" : named(newest)} merged by the runtime into ${short(merges[0]?.head)}${many}; the checks ran on the merge`;
  const parts: string[] = [];
  if (names.length > 0)
    parts.push(
      `git merged files both sides changed without a conflict, read them in the merge: ${line(files(names.slice(0, SYNC_FILES_MAX), counted))}`,
    );
  if (merges.some((p) => p.overlapUnread === true))
    parts.push(
      "git could not list the files both sides changed in a merge, read it",
    );
  return parts.length === 0
    ? { done: true, text: `${what}, which changed no file the task changed` }
    : { done: false, text: `${what} — left for a person: ${parts.join("; ")}` };
}

/**
 * The newest sync of the delivered commit for each base it was looked at with. A sync that never
 * learned its base (its target could not be read) counts until one that knew its base came after.
 */
function newestPerBase(on: readonly Plan[]): Plan[] {
  const last = new Map<string, Plan>();
  for (const p of on) {
    if (p.base !== undefined) last.delete("");
    last.delete(p.base ?? "");
    last.set(p.base ?? "", p);
  }
  return [...last.values()];
}

/**
 * The test plan's lines for the syncs of the delivered commit: the runtime's merges it holds, when
 * there are any (ticked when none changed a file the task changed, left for a person when git
 * merged files both sides changed in any of them — whatever later attempts found, since the
 * delivered commit still holds them all), and, for each base the commit was looked at with, the
 * newest sync run on it: ticked when the branch held the target's head, unticked when the sync did
 * not happen — a failed look is never hidden by a successful one of another base.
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
  const merges = heldMerges(events, recorded, deliveredCommit);
  const lines = merges.length === 0 ? [] : [mergeLine(merges)];
  const on = recorded.filter((p) => p.head === deliveredCommit);
  for (const p of newestPerBase(on)) {
    if (p.outcome === "current" && merges.length === 0)
      lines.push({
        done: true,
        text: `up to date with ${named(p)}: nothing to merge`,
      });
    if (p.outcome === "failed")
      lines.push({
        done: false,
        text: `not brought up to date with its target branch: ${line(p.reason ?? "no reason recorded")}`,
      });
  }
  return lines;
}
