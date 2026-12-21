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
  reason: z.string().optional(),
});

type Plan = z.infer<typeof SyncedPlan>;

const named = (p: Plan) =>
  `${p.base ?? "the target branch"} (${short(p.target)})`;

/**
 * The runtime's merges the delivered commit is made of, newest first: the merge that made it, the
 * one that made that merge's first parent, and so on back to the reviewed commit.
 */
function mergeChain(recorded: readonly Plan[], delivered: string): Plan[] {
  const chain: Plan[] = [];
  let at: string | undefined = delivered;
  while (at !== undefined && chain.length < recorded.length) {
    const sha: string = at;
    const made = recorded.findLast(
      (p) => p.outcome === "merged" && p.merged === sha,
    );
    if (made === undefined) break;
    chain.push(made);
    at = made.head;
  }
  return chain;
}

/**
 * The line of the merges that made the delivered commit: an overlap of any of them stays left for
 * a person, since the delivered commit still holds every one.
 */
function mergeLine(chain: readonly Plan[]): { done: boolean; text: string } {
  const newest = chain[0];
  const oldest = chain.at(-1);
  const names = [...new Set(chain.flatMap((p) => p.overlap ?? []))];
  const counted = chain.some((p) => p.overlapCount !== undefined)
    ? chain.reduce((n, p) => n + (p.overlapCount ?? p.overlap?.length ?? 0), 0)
    : names.length;
  const merges = chain.length > 1 ? ` in ${chain.length} merges` : "";
  const what = `${newest === undefined ? "the target branch" : named(newest)} merged by the runtime into ${short(oldest?.head)}${merges}; the checks ran on the merge`;
  return names.length === 0
    ? { done: true, text: `${what}, which changed no file the task changed` }
    : {
        done: false,
        text: `${what} — left for a person: git merged files both sides changed without a conflict, read them in the merge: ${line(files(names.slice(0, SYNC_FILES_MAX), counted))}`,
      };
}

/**
 * The test plan's lines for the syncs of the delivered commit: the runtime's merges it is made of,
 * when there are any (ticked when none changed a file the task changed, left for a person when git
 * merged files both sides changed in any of them — whatever later attempts found, since the
 * delivered commit still holds them all), and the last sync run on it: ticked when the branch held
 * the target's head, unticked when the sync did not happen.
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
  const chain = mergeChain(recorded, deliveredCommit);
  const on = recorded.findLast((p) => p.head === deliveredCommit);
  const lines = chain.length === 0 ? [] : [mergeLine(chain)];
  if (on?.outcome === "current" && chain.length === 0)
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
