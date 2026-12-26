/**
 * The waits for the machine's work pool that no step reports (`WorkGate.waits`), as events of the
 * task they were in: the pool keeps its rows for a short time, the log keeps them with the task.
 */
import { newEvent, type EventContext, type NewEvent } from "./events.js";
import type { Store } from "./store.js";
import type { WorkWait } from "./work.js";

const keyOf = (startedAt: string | undefined, name: string): string =>
  `${startedAt} ${name}`;

/**
 * One `work.waited` for each wait the task's log does not have. The log is what says which were
 * written, so a runner that was stopped in between writes none twice and leaves none out.
 */
export function waitEvents(
  store: Store,
  taskId: string,
  waits: readonly WorkWait[],
  at: { visit?: number; context: Partial<EventContext> },
): NewEvent[] {
  if (waits.length === 0) return [];
  const written = new Set(
    store
      .eventsOf(taskId, ["work.waited"])
      .map(({ payload }) => keyOf(payload.startedAt, payload.name)),
  );
  return waits.flatMap((wait) => {
    const startedAt = new Date(wait.startedAt).toISOString();
    if (written.has(keyOf(startedAt, wait.label))) return [];
    const { kind, label: name, units, size, waitedMs, behind } = wait;
    return newEvent(
      "work.waited",
      {
        ...(at.visit !== undefined && { visit: at.visit }),
        kind,
        name,
        startedAt,
        units,
        size,
        waitedMs,
        behind,
      },
      at.context,
    );
  });
}
