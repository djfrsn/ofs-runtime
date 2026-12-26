/** Work a command does to a task while its process holds the task's lease, as a runner does. */
import { randomUUID } from "node:crypto";
import type { Store } from "../exec/store.js";

/** How long the lease of such a command lasts when its process dies. */
const LEASE_MS = 60_000;

/**
 * Runs `work` while this process holds the task, so that no runner takes it up and nobody opens it
 * again in the middle. Does nothing, and says false, when a live process holds it already.
 */
export async function holding(
  store: Store,
  taskId: string,
  work: () => Promise<void>,
): Promise<boolean> {
  const owner = randomUUID();
  if (!store.acquireLease(taskId, owner, LEASE_MS).ok) return false;
  const renewing = setInterval(() => {
    try {
      store.renewLease(taskId, owner, LEASE_MS);
    } catch {
      // The store may be busy; the lease lasts for two more of these.
    }
  }, LEASE_MS / 3);
  try {
    await work();
  } finally {
    clearInterval(renewing);
    store.releaseLease(taskId, owner);
  }
  return true;
}
