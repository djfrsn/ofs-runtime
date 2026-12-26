/**
 * Which open gates a task's worker asked for in the middle of its work, and which of them block it:
 * those the factory opens only when a worker asks, because it needs a decision before it can go on.
 * A gate the factory opens by itself waits on a person as it always does, also where the worker
 * asked for it early, as it does for the gate before shipping after a landing failed.
 */
import type { GateRecord, Store, TaskRecord } from "../../../exec/store.js";
import type { TaskRowView } from "../api-types.js";
import { opensByItself } from "./doing.js";

/** The gates of a task that are open and that its worker asked for, oldest first. */
export const askedGates = (store: Store, taskId: string): GateRecord[] =>
  store
    .listGates({ taskId, status: "open" })
    .filter(({ mode }) => mode === "requested");

/** Whether a task at this open gate is blocked, and not only waiting on a person. */
export const blocks = (store: Store, gate: GateRecord): boolean =>
  gate.mode === "requested" && !opensByItself(store, gate);

/** What a row of the list of tasks says of it. */
export const blockedInRow = (
  store: Store,
  { id, status }: TaskRecord,
): Pick<TaskRowView, "blocked"> =>
  status === "waiting_gate" &&
  askedGates(store, id).some((gate) => blocks(store, gate))
    ? { blocked: true }
    : {};
