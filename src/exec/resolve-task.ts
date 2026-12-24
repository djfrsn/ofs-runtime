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
import { UnknownTaskError } from "./errors.js";
import { newEvent, type PayloadMap } from "./events.js";
import { rootRunId } from "./ids.js";
import { InterventionError, type Who } from "./interventions.js";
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
  if (!resolvable(status))
    throw new InterventionError(
      `only a failed or cancelled task can be resolved (task ${taskId} is ${status})`,
    );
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
