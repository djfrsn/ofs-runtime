/**
 * What the workers of a task told about their work: the summary a completed task ended with, and
 * what slowed them down. Read from the log by type; writes nothing.
 */
import type { Store, TaskRecord } from "../../../exec/store.js";
import { fieldsOf, textOf } from "../../../numbers/payload.js";
import type {
  TaskComplaintView,
  TaskSummaryView,
  TaskTold,
} from "./told-types.js";

/** The last output that was accepted with a summary in it, whichever stage it is of. */
function summaryOf(store: Store, taskId: string): TaskSummaryView | undefined {
  for (const event of store
    .eventsOf(taskId, ["output.accepted"])
    .toReversed()) {
    const text = textOf(fieldsOf(event.payload.outputs)["summary"])?.trim();
    if (event.stage !== undefined && text !== undefined && text !== "")
      return { stage: event.stage, at: event.time, text };
  }
  return undefined;
}

const complaintsOf = (store: Store, taskId: string): TaskComplaintView[] =>
  store
    .eventsOf(taskId, ["complaint.reported"])
    .map(({ id, stage, payload: { what, how, cost } }) => ({
      id,
      ...(stage !== undefined && { stage }),
      what,
      how,
      cost,
    }));

export function toldOf(
  store: Store,
  { id, status }: Pick<TaskRecord, "id" | "status">,
): Pick<TaskTold, "summary" | "complaints"> {
  const summary = status === "completed" ? summaryOf(store, id) : undefined;
  const complaints = complaintsOf(store, id);
  return {
    ...(summary !== undefined && { summary }),
    ...(complaints.length > 0 && { complaints }),
  };
}
