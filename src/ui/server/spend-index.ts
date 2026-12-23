/**
 * Per factory, what the spend report needs of every task (its turns, its pull request, its merge),
 * folded from the log and kept up to date by reading only the events appended since the last read.
 * Only the spend route uses it, so the other views pay nothing for it.
 */
import type { Store } from "../../exec/store.js";
import {
  emptyTaskSpend,
  foldTaskSpend,
  SPEND_EVENT_TYPES,
  type TaskSpend,
} from "../../numbers/index.js";
import { readEventBody } from "./event-body.js";

export class SpendIndex {
  private lastSeq = 0;
  readonly tasks = new Map<string, TaskSpend>();
  private readonly store: Store;

  constructor(store: Store) {
    this.store = store;
  }

  /** Reads the events appended since the last call. */
  refresh(): void {
    const max = this.store.maxSeq();
    if (max <= this.lastSeq) return;
    for (const row of this.store.rawEvents({
      afterSeq: this.lastSeq,
      types: SPEND_EVENT_TYPES,
    })) {
      if (row.seq > max) break;
      const event = readEventBody(row.body);
      if (event === undefined) continue;
      let task = this.tasks.get(row.taskId);
      if (!task) {
        task = emptyTaskSpend(row.taskId);
        this.tasks.set(row.taskId, task);
      }
      foldTaskSpend(task, event);
    }
    this.lastSeq = max;
  }
}
