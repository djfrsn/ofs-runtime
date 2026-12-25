/**
 * Per factory, what the numbers of its reviews need of every task, folded from the log and kept up
 * to date by reading only the events appended since the last read. The reviews route,
 * the numbers of one factory and `ofs reviews` read it, so the other views pay nothing for it.
 */
import type { Store } from "../../exec/store.js";
import {
  emptyTaskReviews,
  foldTaskReviews,
  REVIEW_EVENT_TYPES,
  type TaskReviews,
} from "../../numbers/index.js";
import { readEventBody } from "./event-body.js";

export class ReviewsIndex {
  private lastSeq = 0;
  readonly tasks = new Map<string, TaskReviews>();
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
      types: REVIEW_EVENT_TYPES,
    })) {
      if (row.seq > max) break;
      const event = readEventBody(row.body);
      if (event === undefined) continue;
      let task = this.tasks.get(row.taskId);
      if (!task) {
        task = emptyTaskReviews(row.taskId);
        this.tasks.set(row.taskId, task);
      }
      foldTaskReviews(task, event);
    }
    this.lastSeq = max;
  }
}
