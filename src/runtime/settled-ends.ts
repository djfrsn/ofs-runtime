/**
 * The finished tasks `ofs start` has found to owe no `x-ofs.finally` step (docs/execution.md), so
 * that a poll does not read each of them again: a factory's finished tasks only grow in number.
 *
 * Whether an end owes steps follows from the task's own end events and the steps of the copy of the
 * factory it ran under, which never changes. So a task is looked at again only when one of those
 * events is added to its log, by any process.
 */
import { FINALLY_LOG_TYPES } from "../exec/finally-log.js";
import type { Store } from "../exec/store.js";

interface Settled {
  /** The factory's log is read up to here for new end events. */
  seq: number;
  tasks: Set<string>;
}

export class SettledEnds {
  private readonly factories = new Map<string, Settled>();

  /**
   * The ids of the factory's finished tasks that owe nothing, as of now; the caller adds those it
   * finds. Called at the start of a look, before any task is read: an event written after that is
   * seen by the next call. One query when the factory's log has not grown.
   */
  look(factoryId: string, store: Store): Set<string> {
    const seq = store.maxSeq();
    const known = this.factories.get(factoryId);
    if (known === undefined || seq < known.seq) {
      const tasks = new Set<string>();
      this.factories.set(factoryId, { seq, tasks });
      return tasks;
    }
    if (seq > known.seq) {
      const added = store.rawEvents({
        afterSeq: known.seq,
        types: FINALLY_LOG_TYPES,
      });
      for (const event of added) known.tasks.delete(event.taskId);
      known.seq = seq;
    }
    return known.tasks;
  }
}
