/**
 * What a task's log says about a person having finished it **by hand**: `ofs resolve`
 * (decision 335).
 *
 * A task that stopped at its visit limit, whose work a person then finished and merged
 * themselves, has no way to say so: the only choices were `ofs retry`, which runs paid work
 * again, and a task that stays failed for ever. `task.resolved` is that record. It changes
 * nothing about the task: the status stays `failed` or `cancelled`, the failure stays in the log,
 * and nothing earlier is rewritten.
 *
 * **Which resolution stands** is the last `task.resolved` of the task, unless a `task.retried`
 * came after it. A retry gives the task a step to run again, so the end that was resolved is no
 * longer the task's end, and the resolution of that end no longer applies — the next failure is a
 * failure of its own. Resolving again appends another event and the last one is what every reader
 * shows.
 *
 * That rule is written twice, as every part of a task's state is: `rebuildTaskState`
 * (`rebuild.ts`) derives it from the events alone, and `projectEvent` (`projection.ts`) writes it
 * into `tasks.resolved`, the row every reader reads. `ofs verify` compares the two, so a
 * `resolved` value in the row that no event of the log leads to is a difference
 * (`task-resolved`).
 *
 * **A near match** is a commit of the target that holds most of a failed task's change and may be
 * its work (docs/cli.md, "A near match"). `src/runtime/near-match.ts` finds one and
 * `resolve-task.ts` writes the events; what the log says of one is read here too, so that no
 * command loads a module more for it.
 */
import { noteActor, type Actor } from "./actor.js";
import { doneByText } from "./answerer.js";
import type { NearMatchFound, NearMatchRefused } from "./events/task.js";
import type { OfsEvent, TaskResolvedPayload } from "./events.js";
import type { Store, TaskRecord } from "./store.js";

/** A resolution as every reader carries it (`ofs show --json`, the MCP record, the API). */
export interface TaskResolution {
  /** Full commit id of the work, when the person named one. */
  commit?: string;
  /** The repository the commit was found in, as the task's log names it. */
  repo?: string;
  note: string;
  by: string;
  /** The delegate that resolved it, when `by` is `delegate`, and the person it acted for. */
  delegate?: string;
  for?: string;
  /** Time of the `task.resolved` event. */
  at: string;
  /** Who resolved it, as the event records them; absent in a log from before that. */
  actor?: Actor;
}

/**
 * The events that set or end a resolution: what `projection.ts` writes into `tasks.resolved`,
 * what `rebuildTaskState` derives from the log alone, and what `ofs verify` compares.
 */
export const RESOLVED_EVENTS: ReadonlySet<string> = new Set([
  "task.resolved",
  "task.reopened",
  "task.retried",
]);

/** The resolution one `task.resolved` event records. */
export function resolutionOf(
  event: Extract<OfsEvent, { type: "task.resolved" }>,
): TaskResolution {
  const out: TaskResolution = {
    note: event.payload.note,
    by: event.payload.by,
    at: event.time,
  };
  if (event.payload.commit !== undefined) out.commit = event.payload.commit;
  if (event.payload.repo !== undefined) out.repo = event.payload.repo;
  const { delegate, for: person } = event.payload;
  if (delegate !== undefined) out.delegate = delegate;
  if (person !== undefined) out.for = person;
  noteActor(out, event.payload.actor);
  return out;
}

/**
 * The line `ofs log` prints for a `task.resolved` event. `note` is the note as that reader
 * quotes and shortens it, so this module needs nothing of the renderer.
 */
export function resolvedLogText(
  payload: TaskResolvedPayload,
  note: string,
): string {
  const where =
    payload.commit === undefined
      ? ""
      : ` (commit ${payload.commit.slice(0, 12)}${payload.repo === undefined ? "" : ` in ${payload.repo}`})`;
  return `task resolved by ${doneByText(payload)} via ${payload.channel}${where}: ${note}`;
}

/** The near match that waits for an answer, as every reader carries it. */
export interface NearMatch extends Omit<NearMatchFound, "kind"> {
  /** When the runner found it. */
  at: string;
}

/** How much of a task's change a commit holds. */
type Share = Pick<NearMatchFound, "commit" | "matching" | "total">;

/** The events a near match is read from. */
export const NEAR_MATCH_EVENTS = [
  "task.near_match",
  "task.reopened",
  "task.retried",
  "task.resolved",
] as const;

export interface NearMatchState {
  /** The one that waits for an answer. */
  waiting?: NearMatch;
  /** The commits somebody said are not the task's work. */
  refused: ReadonlySet<string>;
  /** What was offered since the last retry or the last new round, which gives the task other work. */
  offered: readonly Share[];
}

/** Reads the state from the task's `NEAR_MATCH_EVENTS`, in log order. */
export function nearMatchState(events: readonly OfsEvent[]): NearMatchState {
  const refused = new Set<string>();
  let offered: Share[] = [];
  let waiting: NearMatch | undefined;
  for (const event of events) {
    if (event.type === "task.retried" || event.type === "task.reopened")
      offered = [];
    if (event.type !== "task.near_match") {
      // A resolution, a retry and a new round all end it.
      waiting = undefined;
      continue;
    }
    if (event.payload.kind === "found") {
      const { kind: _kind, ...found } = event.payload;
      waiting = { ...found, at: event.time };
      offered.push(found);
      continue;
    }
    refused.add(event.payload.commit);
    if (waiting?.commit === event.payload.commit) waiting = undefined;
  }
  return waiting === undefined
    ? { refused, offered }
    : { waiting, refused, offered };
}

/** Whether a commit may be offered: nobody refused it, and it is better than each one offered. */
export function mayOffer(state: NearMatchState, one: Share): boolean {
  return (
    !state.refused.has(one.commit) &&
    state.offered.every(
      (before) => one.matching * before.total > before.matching * one.total,
    )
  );
}

/** The near match that waits for an answer on a failed or cancelled task nobody resolved. */
export function waitingNearMatch(
  store: Store,
  task: TaskRecord,
): NearMatch | undefined {
  if (task.status !== "failed" && task.status !== "cancelled") return undefined;
  if (task.resolved !== undefined) return undefined;
  return nearMatchState(store.eventsOf(task.id, NEAR_MATCH_EVENTS)).waiting;
}

/** `41 of 42 changed lines are in example-org/web at 9f1c2b4e7a08 "Fix the header"`. */
export function nearMatchText(
  match: Pick<
    NearMatchFound,
    "matching" | "total" | "repo" | "commit" | "title"
  >,
): string {
  return `${match.matching} of ${match.total} changed lines are in ${match.repo} at ${match.commit.slice(0, 12)} ${JSON.stringify(match.title)}`;
}

/** The line `ofs log` prints for a `task.near_match` event; `note` as in `resolvedLogText`. */
export function nearMatchLogText(
  payload: NearMatchFound | NearMatchRefused,
  note: string,
): string {
  if (payload.kind === "found")
    return `near match found: ${nearMatchText(payload)}`;
  return `near match refused by ${doneByText(payload)} via ${payload.channel}: commit ${payload.commit.slice(0, 12)} in ${payload.repo} is not the task's work${note}`;
}
