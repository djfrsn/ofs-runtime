/** What a task asks for when it wants a run slot (`slots.ts`), read from its log, its queue and the config. */
import { limitWaitOf } from "../exec/limit-wait.js";
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { type RunLimits, slotsAsked } from "./factory-slots.js";
import type { SlotRequest } from "./slots.js";

/** Whether the automation that started the task lets it go first, as its `task.created` says. */
export function goesFirst(store: Store, taskId: string): boolean {
  return store
    .eventsOf(taskId, ["task.created"])
    .some(
      (e) => e.type === "task.created" && e.payload.trigger?.urgent === true,
    );
}

/** What releases a step of a task, and what shows that the step ran or that none is left. */
const RELEASE_EVENTS = [
  "gate.answered",
  "turn.completed",
  "command.started",
  "task.completed",
  "task.failed",
  "task.cancelled",
] as const;

/**
 * Whether the task's next step is the one an answered gate released: since the answer no stage had
 * its turn or its command. It is read from the log, so a runner that stopped in between changes
 * nothing. The turns that choose an edge or write a title are no step of a stage.
 */
function releasedByGate(store: Store, taskId: string): boolean {
  const last = store
    .eventsOf(taskId, RELEASE_EVENTS)
    .findLast((e) => e.type !== "turn.completed" || e.payload.kind === "stage");
  return last?.type === "gate.answered";
}

/** Whether the task waited to run the command of its stage again, and not for a usage limit. */
function runsCommandAgain(store: Store, taskId: string): boolean {
  const task = store.getTask(taskId);
  return (
    task?.status === "waiting_retry" && limitWaitOf(store, task) === undefined
  );
}

/** The request for a slot for one task of `entry`, under the limits as they are now. */
export function slotRequestOf(
  entry: RegisteredFactory,
  store: Store,
  taskId: string,
  limits: RunLimits,
): SlotRequest {
  const request: SlotRequest = {
    factoryId: entry.id,
    taskId,
    ...slotsAsked(entry, store, limits),
    urgent: goesFirst(store, taskId),
  };
  if (
    request.urgent !== true &&
    (runsCommandAgain(store, taskId) || releasedByGate(store, taskId))
  ) {
    request.urgent = true;
    request.slotOnly = true;
  }
  return request;
}
