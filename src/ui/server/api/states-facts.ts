/**
 * The stages each task has been in and its marks, folded with the rest of a factory's index
 * (`index-cache.ts`), so a list of tasks reads no log for their states.
 */
import {
  edgeChosen,
  markGiven,
  newTrace,
  reopenedAt,
  stageStarted,
  type StageTrace,
} from "../../../exec/task-states.js";
import type { NumbersEvent } from "../../../numbers/index.js";
import { fieldsOf, textOf } from "../../../numbers/payload.js";

type TraceEvent = Pick<NumbersEvent, "stage" | "payload">;

/** What each type of event adds to a trace; one that lacks what it needs changes nothing. */
const FOLDS = new Map<string, (trace: StageTrace, event: TraceEvent) => void>([
  [
    "stage.started",
    (trace, { stage }) => {
      if (stage !== undefined) stageStarted(trace, stage);
    },
  ],
  [
    "edge.chosen",
    (trace, { payload }) => {
      const from = textOf(fieldsOf(payload)["from"]);
      const to = textOf(fieldsOf(payload)["to"]);
      if (from !== undefined && to !== undefined) edgeChosen(trace, from, to);
    },
  ],
  [
    "task.reopened",
    (trace, { payload }) => {
      const from = textOf(fieldsOf(payload)["from"]);
      if (from !== undefined) reopenedAt(trace, from);
    },
  ],
  ["mark.given", foldMark],
]);

function foldMark(trace: StageTrace, { payload }: TraceEvent): void {
  const fields = fieldsOf(payload);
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

/** Folds an event into the trace of its task. */
export function foldTrace(
  all: Map<string, StageTrace>,
  taskId: string,
  event: Pick<NumbersEvent, "type" | "stage" | "payload">,
): void {
  const fold = FOLDS.get(event.type);
  if (fold === undefined) return;
  const trace = all.get(taskId) ?? newTrace();
  all.set(taskId, trace);
  fold(trace, event);
}
