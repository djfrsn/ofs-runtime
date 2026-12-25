/**
 * Which open gates a task's worker asked for in the middle of its work, because it needs a decision
 * before it can go on. A gate at the end of a stage, or one the runtime opened at a limit, is none
 * of them.
 */
import type { GateRecord, Store, TaskRecord } from "../../../exec/store.js";
import type { TaskRowView } from "../api-types.js";

/** Whether the worker itself asked for the gate (`mode: "requested"`). */
export const needsDecision = ({ mode }: Pick<GateRecord, "mode">): boolean =>
  mode === "requested";

/** The gates of a task that are open and that its worker asked for, oldest first. */
export const decisionsOf = (store: Store, taskId: string): GateRecord[] =>
  store.listGates({ taskId, status: "open" }).filter(needsDecision);

/** What a row of the list of tasks says of it. */
export const blockedInRow = (
  store: Store,
  { id, status }: TaskRecord,
): Pick<TaskRowView, "blocked"> =>
  status === "waiting_gate" && decisionsOf(store, id).length > 0
    ? { blocked: true }
    : {};
