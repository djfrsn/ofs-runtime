/** Reads the trace of one task (docs/telemetry.md) from its store and the recorded operations. */
import type { TaskStatus } from "../exec/store.js";
import { recordedOf } from "../telemetry/read.js";
import { type Trace, traceOf } from "../telemetry/trace.js";
import { timesNow } from "./read.js";
import { locateTask, type StoreSource } from "./records.js";

/** A task that has not ended runs, also while it waits. */
const stateOf = (status: TaskStatus): Trace["state"] =>
  status === "completed" || status === "failed" || status === "cancelled"
    ? status
    : "running";

/** The trace of the task, up to now while it has not ended. Writes nothing. */
export function readTrace(runtime: StoreSource, named: string): Trace {
  // The store is read by the task's own id: `named` may be its ticket key.
  const { store, entry, task } = locateTask(runtime, named);
  return store.snapshot(() => {
    const events = store.events(task.id);
    const times = timesNow(store, task.id);
    const at = { factory: entry.id, task: task.id };
    return traceOf({
      task: task.id,
      state: stateOf(store.getTask(task.id)?.status ?? task.status),
      events,
      turns: store.turns(task.id),
      times,
      recorded: recordedOf(store.paths.home, at, times.now),
    });
  });
}
