/**
 * The stages each task has been in and its marks, folded with the rest of a factory's index
 * (`index-cache.ts`), so a list of tasks reads no log for their states.
 */
import {
  edgeChosen,
  markGiven,
  newTrace,
  stageStarted,
  type StageTrace,
} from "../../../exec/task-states.js";
import type { NumbersEvent } from "../../../numbers/index.js";
import { fieldsOf, textOf } from "../../../numbers/payload.js";

/** Folds an event into the trace of its task; one that lacks what it needs changes nothing. */
export function foldTrace(
  all: Map<string, StageTrace>,
  taskId: string,
  event: Pick<NumbersEvent, "type" | "stage" | "payload">,
): void {
  const { type, stage } = event;
  if (
    type !== "stage.started" &&
    type !== "edge.chosen" &&
    type !== "mark.given"
  )
    return;
  const trace = all.get(taskId) ?? newTrace();
  all.set(taskId, trace);
  if (type === "stage.started") {
    if (stage !== undefined) stageStarted(trace, stage);
    return;
  }
  const fields = fieldsOf(event.payload);
  if (type === "edge.chosen") {
    const from = textOf(fields["from"]);
    const to = textOf(fields["to"]);
    if (from !== undefined && to !== undefined) edgeChosen(trace, from, to);
    return;
  }
  const mark = textOf(fields["mark"]);
  const commit = textOf(fields["commit"]);
  if (mark === undefined || commit === undefined) return;
  const link = textOf(fields["link"]);
  const reason = textOf(fields["reason"]);
  markGiven(trace, {
    mark,
    // Anything but green is not: a mark this page cannot read counts for nothing reached.
    result: fields["result"] === "green" ? "green" : "red",
    commit,
    ...(link !== undefined && { link }),
    ...(reason !== undefined && { reason }),
  });
}
