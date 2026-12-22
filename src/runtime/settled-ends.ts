/**
 * The finished tasks `ofs start` has found to owe no `x-ofs.finally` step (docs/execution.md), so
 * that a poll does not read each of them again: a factory's finished tasks only grow in number.
 *
 * Whether an end owes steps follows from two things: the task's own end events, and the steps its
 * factory's files declare. A task is looked at again when either changes: when one of those events
 * is added to its log, by any process, or when the steps of the registered folder change. The
 * files of a task read from a branch are those of one commit and never change.
 */
import { FINALLY_LOG_TYPES } from "../exec/finally-log.js";
import type { Store } from "../exec/store.js";
import type { RegisteredFactory } from "../registry/config.js";
import { folderFinallySteps } from "./finally.js";

interface Settled {
  /** The registered folder and the names of the steps it declared when the tasks were judged. */
  files: string;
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
  look(entry: RegisteredFactory, store: Store): Set<string> {
    const names = folderFinallySteps(entry.path)?.map((step) => step.name);
    const files = JSON.stringify([entry.path, names ?? null]);
    const seq = store.maxSeq();
    const known = this.factories.get(entry.id);
    if (known === undefined || known.files !== files || seq < known.seq) {
      const tasks = new Set<string>();
      this.factories.set(entry.id, { files, seq, tasks });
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
