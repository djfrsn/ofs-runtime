/** The one check of whether a task's lease holds now, for whoever has the store and the task's id. */
import type { Store } from "./store.js";

/** Whether a live runner holds the task's lease. */
export function leaseHeld(store: Store, taskId: string): boolean {
  const lease = store.leaseOwner(taskId);
  return lease !== undefined && lease.expiresAt > store.now();
}
