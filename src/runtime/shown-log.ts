/**
 * A task's log as a person or an agent reads it: the stored one without the grades of a scorer that
 * is not validated (docs/measure.md, "Hidden until validated"). Apart from `read.ts`, since only
 * the log of a scored task needs the scorers and what reads them.
 */
import { veilOfTask } from "../measure/veil.js";
import { readTaskLog } from "./read.js";
import { locateTask } from "./records.js";
import type { Runtime } from "./runtime.js";

/** The task is named by its id or by its ticket key. */
export function shownTaskLog(
  runtime: Runtime,
  named: string,
): ReturnType<typeof readTaskLog> {
  const log = readTaskLog(runtime, named);
  const { entry, store } = locateTask(runtime, log.taskId);
  const veil = veilOfTask(store, log.taskId, entry, runtime.env);
  return { ...log, events: log.events.map((event) => veil.event(event)) };
}
