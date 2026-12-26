/** The states of a task in its summary (`records.ts`): the events they need, and the field. */
import { DELIVER_LOG_TYPES } from "../deliver/state.js";
import type { OfsEvent } from "../exec/events.js";
import type { FactoryState } from "../exec/factory-digest.js";
import { taskStates } from "../exec/state-routes.js";
import type { TaskStates } from "../exec/states-types.js";
import type { Store, TaskRecord } from "../exec/store.js";
import { TRACE_LOG_TYPES, traceOf } from "../exec/task-states.js";

const WITH_MARKS = [...DELIVER_LOG_TYPES, "mark.given"] as const;
const WITH_STAGES = [...DELIVER_LOG_TYPES, ...TRACE_LOG_TYPES] as const;

/** What a summary reads of a task without states, and of one with them: its stages too. */
export const summaryTypes = ({ states }: FactoryState) =>
  states === undefined ? WITH_MARKS : WITH_STAGES;

/** How far the task is in its states, or no field at all. */
export function statesField(
  store: Store,
  { status }: TaskRecord,
  factory: FactoryState,
  events: readonly OfsEvent[],
): { states?: TaskStates } {
  const states = taskStates(store, status, factory, traceOf(events));
  return states === undefined ? {} : { states };
}
