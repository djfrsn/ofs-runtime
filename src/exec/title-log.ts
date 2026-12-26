/** What the log holds of a task's title: whether a model may write one, and which events that made. */
import type { TurnKind } from "../model/types.js";
import type { OfsEvent } from "./events.js";
import type { Store } from "./store.js";

/** Whether a turn of this kind is one of the small model: it is none of the task's own work. */
export const isSmallTurn = (kind: TurnKind): boolean =>
  kind === "title" || kind === "sort" || kind === "branch";

/**
 * Whether the event is of the title a model wrote, or could not write, or is the turn that chose
 * the task's branch. That happens beside or before the task's work and is none of it.
 */
export function isTitleEvent(event: OfsEvent): boolean {
  if (event.type === "title.failed") return true;
  if (event.type === "task.renamed")
    return event.payload.writtenBy !== undefined;
  return event.type === "turn.completed" && isSmallTurn(event.payload.kind);
}

/**
 * Whether a model may write the task's title: nobody gave it a name at its start or since, nobody
 * took its name away, and no model was asked to the end before. A log from before names were
 * derived has a name without its origin: a person gave it.
 */
export function wantsTitle(store: Store, taskId: string): boolean {
  const [created, ...later] = store.eventsOf(taskId, [
    "task.created",
    "task.renamed",
    "title.failed",
  ]);
  if (created?.type !== "task.created" || later.length > 0) return false;
  const { name, nameFrom } = created.payload;
  return name === undefined || nameFrom === "derived";
}
