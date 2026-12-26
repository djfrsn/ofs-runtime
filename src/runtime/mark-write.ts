/**
 * Writing a mark, once it is settled who gives it and to which tasks: for `ofs mark` and for the
 * answer to a version (`ofs done`). Nothing here checks who acts.
 */
import type { CommitMark } from "../exec/commit-marks.js";
import { newEvent } from "../exec/events.js";
import { rootRunId } from "../exec/ids.js";
import type { Store } from "../exec/store.js";
import { TRACE_LOG_TYPES, traceOf } from "../exec/task-states.js";
import { lacks } from "./commit-reach.js";

export const marksOf = (store: Store, taskId: string) =>
  traceOf(store.eventsOf(taskId, TRACE_LOG_TYPES)).marks;

/** Writes what is said of the commit, and the mark into each of `among` that lacks it by now. */
export function writeMark(
  store: Store,
  said: Omit<CommitMark, "tasks">,
  among: readonly string[],
  isHeld: (commit: string) => boolean,
): { tasks: string[]; unchanged: boolean } {
  return store.transaction(() => {
    const tasks = [...new Set(among)].filter((id) =>
      lacks(marksOf(store, id).get(said.mark), said, isHeld),
    );
    const [last] = store.commitMarks.last(1, said);
    if (tasks.length === 0 && last?.result === said.result)
      return { tasks, unchanged: true };
    const { repo: _repo, ...payload } = said;
    for (const id of tasks)
      store.append(id, [newEvent("mark.given", { ...payload })], {
        runId: rootRunId(id),
      });
    store.commitMarks.add({ ...said, tasks }, store.now());
    return { tasks, unchanged: false };
  });
}
