import { noteActor, type Actor } from "./actor.js";
import { UnknownTaskError } from "./errors.js";
import type { DelegatedFields } from "./event-payloads.js";
import { newEvent, type PayloadMap } from "./events.js";
import { rootRunId } from "./ids.js";
import type { Phase, Position } from "./position.js";
import { TERMINAL_STATUSES, type Store } from "./store.js";

/** Human interventions besides gate answers. Each one is a first-class event in the log. */

export class InterventionError extends Error {}

export interface Who {
  /** Who did it (as the channel identifies them). */
  by: string;
  /** Where it came from, e.g. `cli`, `mcp`. Default `api`. */
  channel?: string;
  /** Whether it came from an interactive terminal; recorded when known. */
  interactive?: boolean;
  /** Who it is in the one shape of `actor.ts`, recorded beside `by`. */
  actor?: Actor;
  /** Set when a delegate gave the command: its name, for whom, and the rule that allowed it. */
  delegated?: Required<DelegatedFields>;
}

export { rootRunId };

/**
 * Cancels a task that has not finished. Open gates stay in the log as they are; a runner working
 * on the task drops its current step and stops.
 */
export function cancelTask(
  store: Store,
  taskId: string,
  who: Who & { reason?: string },
): void {
  store.transaction(() => {
    const task = store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    if (TERMINAL_STATUSES.includes(task.status)) {
      throw new InterventionError(`task ${taskId} is already ${task.status}`);
    }
    const payload: PayloadMap["task.cancelled"] = {
      reason: who.reason ?? "cancelled",
      by: who.by,
      channel: who.channel ?? "api",
    };
    if (who.interactive !== undefined) payload.interactive = who.interactive;
    noteActor(payload, who.actor);
    Object.assign(payload, who.delegated);
    store.append(taskId, [newEvent("task.cancelled", payload)], {
      runId: rootRunId(taskId),
    });
  });
}

/**
 * Makes a failed task runnable again from the step that failed, with a fresh budget for the
 * bound that stopped it: attempts start again at 1 (the agent still gets the last feedback), and
 * a stage whose visit limit was hit may be entered once more, and so may each other stage of its
 * loop until the task is back at it (`extraRound` in `visit-limit.ts`). The next `run` continues.
 */
export function retryTask(
  store: Store,
  taskId: string,
  who: Who & { note?: string },
): void {
  store.transaction(() => {
    const task = store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    if (task.status !== "failed")
      throw new InterventionError(
        `only a failed task can be retried (task ${taskId} is ${task.status})`,
      );
    const position = retryPosition(store.getPosition(taskId));
    const payload: PayloadMap["task.retried"] = {
      by: who.by,
      channel: who.channel ?? "api",
      previousFailure: task.failureReason ?? "",
      position,
    };
    if (who.interactive !== undefined) payload.interactive = who.interactive;
    if (who.note !== undefined) payload.note = who.note;
    noteActor(payload, who.actor);
    Object.assign(payload, who.delegated);
    store.append(taskId, [newEvent("task.retried", payload)], {
      runId: rootRunId(taskId),
    });
  });
}

function retryPosition(position: Position): Position {
  const phase: Phase = structuredClone(position.phase);
  switch (phase.kind) {
    case "edges":
    case "turn":
    case "gates":
    case "checks":
      phase.attempt = 1;
      break;
    case "enter":
      // Stopped at the gate of a delivery's return: that gate opens again for a new decision.
      if (phase.held === undefined) phase.force = true;
      break;
    case "wait":
      break;
    // A command stage has no attempt to give back: `x-ofs.maxAttempts` does not apply to it,
    // and a retry is exactly what runs its command again (docs/execution.md). A stage that was
    // waiting to be run again starts the command at once and with fresh limits: the runs made
    // and the due time of this visit are dropped.
    case "command":
      delete phase.retry;
      break;
    case "done":
      throw new InterventionError("the task has no step left to retry");
  }
  return { stack: position.stack, phase };
}
