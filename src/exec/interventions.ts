import { noteActor, type Actor } from "./actor.js";
import { otherRunningFix } from "./complaint-fixes.js";
import { UnknownTaskError } from "./errors.js";
import type { DelegatedFields } from "./event-payloads.js";
import { newEvent, type NewEvent, type PayloadMap } from "./events.js";
import { rootRunId } from "./ids.js";
import { mergedStages, recordedMerge } from "./landed.js";
import { limitWaitOf } from "./limit-wait.js";
import type { Phase, Position } from "./position.js";
import type { TaskResolution } from "./resolution.js";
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
 * Makes a failed or cancelled task runnable again from the step it ended at. The next `run`
 * continues.
 *
 * A failed step gets a fresh budget for the bound that stopped it: attempts start again at 1 (the
 * agent still gets the last feedback), and a stage whose visit limit was hit may be entered once
 * more, and so may each other stage of its loop until the task is back at it (`extraRound` in
 * `visit-limit.ts`).
 *
 * No bound stopped a cancelled task, so its limits stay where they were: it goes on in the same
 * visit, with the attempt that was cut asked again (1020). At a gate that waits for
 * an answer it waits there again.
 *
 * A task that waits for its agent's usage limit stands where it stood, with its attempts: its turn
 * is asked at once, whatever the limit says (`askedForByPerson`).
 */
export function retryTask(
  store: Store,
  taskId: string,
  who: Who & { note?: string },
): void {
  store.transaction(() => {
    const task = store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    const { status } = task;
    const limited = limitWaitOf(store, task) !== undefined;
    if (status !== "failed" && status !== "cancelled" && !limited)
      throw new InterventionError(
        `only a failed or cancelled task can be retried, or one that waits for its agent's usage limit (task ${taskId} is ${status})`,
      );
    const landed =
      status === "cancelled"
        ? landedAs(store, taskId, task.resolved)
        : undefined;
    if (landed !== undefined)
      throw new InterventionError(
        `task ${taskId} is cancelled and its change already landed (${landed}), so there is nothing to retry; start a new task for what is still to be done`,
      );
    const fix = otherRunningFix(store, taskId);
    if (fix !== undefined)
      throw new InterventionError(
        `task ${taskId} fixes the complaints ${fix.group}, and another fix of them is running (${fix.taskId}); retry it when that one has ended`,
      );
    const position = retryPosition(
      store.getPosition(taskId),
      status === "failed",
    );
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
    store.append(
      taskId,
      [
        newEvent("task.retried", payload),
        ...waitAgain(store, taskId, position),
      ],
      { runId: rootRunId(taskId) },
    );
  });
}

/**
 * How the log says that the task's change is on its target: the commit it was resolved with, a
 * merge recorded since the last retry, or a stage whose latest outputs say `result: merged`, which
 * a landing writes (docs/delivery.md, "Landing"). Undefined when it says none of them.
 */
function landedAs(
  store: Store,
  taskId: string,
  resolved: TaskResolution | undefined,
): string | undefined {
  if (resolved?.commit !== undefined)
    return `it is resolved with commit ${resolved.commit.slice(0, 12)}`;
  if (recordedMerge(store, taskId) !== undefined)
    return "a merge of its pull request is recorded";
  const stage = mergedStages(store, taskId).at(-1)?.stage;
  if (stage !== undefined) return `stage ${stage} ended with result merged`;
  return undefined;
}

/**
 * The events that leave a retried task waiting at its gate, when the gate has no answer to go on
 * with. An answer that itself cancelled the task (`x-ofs.cancel`) is taken back, or the task would
 * be cancelled by it again at once. Any other answer stands, and the task goes on with it.
 */
function waitAgain(
  store: Store,
  taskId: string,
  position: Position,
): NewEvent[] {
  const { phase } = position;
  if (phase.kind !== "wait") return [];
  const gate = store.getGate(phase.gateId);
  if (gate === undefined) return [];
  const events: NewEvent[] = [];
  if (gate.status === "answered") {
    // Only the step that cancels leaves a gate (`gate.resumed`) and keeps the task's position.
    const last = store
      .eventsOf(taskId, ["gate.answered", "gate.resumed"])
      .findLast(({ payload }) => payload.gateId === gate.id);
    if (last?.type !== "gate.resumed") return [];
    events.push(
      newEvent(
        "gate.reopened",
        {
          gateId: gate.id,
          gate: gate.gate,
          differences: [],
          found: [],
          reason: `the answer ${JSON.stringify(gate.choice ?? "")} to gate ${gate.gate} (${gate.id}) cancelled the task, and the task was retried: the gate waits for a new answer: ofs answer ${gate.id}`,
        },
        { stage: gate.stage },
      ),
    );
  }
  events.push(
    newEvent("step.committed", {
      step: "task.retried",
      status: "waiting_gate",
      position,
    }),
  );
  return events;
}

/** Where a retried task goes on. `failed`: a bound stopped it, and that bound starts again. */
function retryPosition(position: Position, failed: boolean): Position {
  const phase: Phase = structuredClone(position.phase);
  switch (phase.kind) {
    case "edges":
    case "turn":
    case "gates":
    case "checks":
      if (failed) phase.attempt = 1;
      break;
    case "enter":
      // Stopped at the gate of a delivery's return: that gate opens again for a new decision.
      if (failed && phase.held === undefined) phase.force = true;
      break;
    case "wait":
      break;
    // A command stage has no attempt to give back: `x-ofs.maxAttempts` does not apply to it,
    // and a retry is exactly what runs its command again (docs/execution.md). A stage that was
    // waiting to be run again starts the command at once and with fresh limits: the runs made
    // and the due time of this visit are dropped. After a cancel too, since those limits are of
    // time, and nobody waited while the task was cancelled.
    case "command":
      delete phase.retry;
      break;
    case "done":
      throw new InterventionError("the task has no step left to retry");
  }
  return { stack: position.stack, phase };
}
