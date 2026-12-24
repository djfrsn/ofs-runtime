/**
 * Writing the record of a task whose work is done although the factory did not finish it: one a
 * person finished by hand (`ofs resolve`, decision 335), and one whose work the runner found in
 * its target branch (`src/runtime/found-work.ts`, D-found-work-1).
 *
 * Kept apart from `resolution.ts`, which reads it: the read side is reachable from
 * `src/runtime/api.ts` and therefore from the MCP server, and this one must not be — resolving a
 * task is a person's, like `cancelTask` and `retryTask` beside it in `interventions.ts`.
 */
import { noteActor, RUNTIME_ACTOR } from "./actor.js";
import { DELEGATE_BY } from "./answerer.js";
import { UnknownTaskError } from "./errors.js";
import { newEvent, type PayloadMap } from "./events.js";
import type { NearMatchFound, NearMatchRefused } from "./events/task.js";
import { rootRunId } from "./ids.js";
import { InterventionError, type Who } from "./interventions.js";
import {
  mayOffer,
  NEAR_MATCH_EVENTS,
  type NearMatch,
  nearMatchState,
  waitingNearMatch,
} from "./resolution.js";
import type { Store, TaskStatus } from "./store.js";

/** The statuses a task may be resolved in: the factory did not finish it. */
const RESOLVABLE_STATUSES = ["failed", "cancelled"] as const;

const resolvable = (status: TaskStatus): boolean =>
  RESOLVABLE_STATUSES.some((one) => one === status);

/** What is recorded of the work: a person's words, or where the runner found it. */
export interface Resolution {
  /** Why it counts as done. Required and not empty. */
  note: string;
  /** Full commit id of the work, when one is named. */
  commit?: string;
  /** The repository that commit was found in, as the task's log names it. */
  repo?: string;
}

function assertEnded(taskId: string, status: TaskStatus): void {
  if (!resolvable(status))
    throw new InterventionError(
      `only a failed or cancelled task can be resolved (task ${taskId} is ${status})`,
    );
}

/**
 * Throws the usage error of a task that may not be resolved, or of a note that says nothing. The
 * caller checks it before it looks for a commit, so a person is told the status first; the write
 * below checks it again in the transaction that appends the event.
 */
export function assertResolvable(
  taskId: string,
  status: TaskStatus,
  note: string,
): void {
  assertEnded(taskId, status);
  if (note.trim() === "")
    throw new InterventionError(
      `--note is required and may not be empty (task ${taskId})`,
    );
}

/**
 * Appends `task.resolved` for a failed or cancelled task. Nothing about the task changes: the
 * status, the failure reason and the position stay as the end left them. Resolving a task again
 * appends another event, and the last one is the one every reader shows.
 */
export function resolveTask(
  store: Store,
  taskId: string,
  resolution: Resolution,
  who: Who,
): void {
  store.transaction(() => {
    const task = store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    assertResolvable(taskId, task.status, resolution.note);
    const payload: PayloadMap["task.resolved"] = {
      note: resolution.note,
      by: who.by,
      channel: who.channel ?? "api",
    };
    if (resolution.commit !== undefined) payload.commit = resolution.commit;
    if (resolution.repo !== undefined) payload.repo = resolution.repo;
    if (who.interactive !== undefined) payload.interactive = who.interactive;
    noteActor(payload, who.actor);
    Object.assign(payload, who.delegated);
    store.append(taskId, [newEvent("task.resolved", payload)], {
      runId: rootRunId(taskId),
    });
  });
}

/**
 * Appends `task.resolved` as the runtime, for a task whose work it found in its target branch.
 * Returns false and writes nothing when the task is not to be resolved any more: somebody resolved
 * or retried it since the caller looked. The check and the write are one transaction, so the
 * runtime never adds a second resolution to one that stands.
 */
export function resolveFoundTask(
  store: Store,
  taskId: string,
  resolution: Resolution,
): boolean {
  return store.transaction(() => {
    const task = store.getTask(taskId);
    if (task === undefined || task.resolved !== undefined) return false;
    if (!resolvable(task.status)) return false;
    resolveTask(store, taskId, resolution, {
      by: "runtime",
      channel: "runtime",
      actor: RUNTIME_ACTOR,
    });
    return true;
  });
}

/**
 * Records a near match the runner found (docs/cli.md, "A near match"). Returns false and writes
 * nothing when it may not be offered: the task was resolved or retried since the caller looked,
 * somebody said no to this commit, or one at least as good was offered.
 */
export function recordNearMatch(
  store: Store,
  taskId: string,
  found: NearMatchFound,
): boolean {
  return store.transaction(() => {
    const task = store.getTask(taskId);
    if (task === undefined || task.resolved !== undefined) return false;
    if (!resolvable(task.status)) return false;
    const state = nearMatchState(store.eventsOf(taskId, NEAR_MATCH_EVENTS));
    if (!mayOffer(state, found)) return false;
    store.append(taskId, [newEvent("task.near_match", found)], {
      runId: rootRunId(taskId),
    });
    return true;
  });
}

/** An answer to the near match that waits on a task. */
export interface NearMatchAnswer {
  /** Whether the commit is the task's work. */
  isWork: boolean;
  /** The commit answered about, full or abbreviated: a better one may have been found since. */
  commit: string;
  note?: string;
}

/** The near match that waits on the task, when it is the commit the answer names. */
function answeredMatch(store: Store, taskId: string, named: string): NearMatch {
  const task = store.getTask(taskId);
  if (!task) throw new UnknownTaskError(taskId);
  assertEnded(taskId, task.status);
  const match = waitingNearMatch(store, task);
  if (match === undefined)
    throw new InterventionError(
      `no near match waits for an answer on task ${taskId}`,
    );
  const abbreviated = /^[0-9a-f]{4,64}$/i.test(named);
  if (!abbreviated || !match.commit.startsWith(named.toLowerCase()))
    throw new InterventionError(
      `${JSON.stringify(named)} is not the commit that waits for an answer on task ${taskId}: that is ${match.commit}`,
    );
  return match;
}

/**
 * Answers the near match that waits on a task. Yes appends `task.resolved` with its commit and a
 * note that says it was confirmed. No appends that this commit is not the task's work, and it is
 * never offered for the task again. The check and the write are one transaction, so an answer is
 * recorded once.
 */
export function answerNearMatch(
  store: Store,
  taskId: string,
  { isWork, commit: named, note }: NearMatchAnswer,
  who: Who,
): void {
  store.transaction(() => {
    const match = answeredMatch(store, taskId, named);
    const { commit, repo, matching, total } = match;
    const words = note?.trim() ?? "";
    if (isWork) {
      const by = who.by === DELEGATE_BY ? "a delegate" : "a person";
      const confirmed = `near match confirmed by ${by}: the commit holds ${matching} of the ${total} lines the task changed`;
      const text = words === "" ? confirmed : `${confirmed}; ${words}`;
      resolveTask(store, taskId, { note: text, commit, repo }, who);
      return;
    }
    const payload: NearMatchRefused = {
      kind: "refused",
      repo,
      commit,
      by: who.by,
      channel: who.channel ?? "api",
    };
    if (words !== "") payload.note = words;
    if (who.interactive !== undefined) payload.interactive = who.interactive;
    noteActor(payload, who.actor);
    Object.assign(payload, who.delegated);
    store.append(taskId, [newEvent("task.near_match", payload)], {
      runId: rootRunId(taskId),
    });
  });
}
