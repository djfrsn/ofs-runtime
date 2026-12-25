/**
 * Per factory, what the spend report needs of every task (its turns, its pull request, its merge),
 * folded from the log and kept up to date by reading only the events appended since the last read.
 * Only the spend route, the headlines of the Dashboard and the numbers split by worker use it, so
 * the other views pay nothing.
 */
import type { Store } from "../../exec/store.js";
import {
  emptyTaskSpend,
  foldTaskSpend,
  SPEND_EVENT_TYPES,
  type TaskSpend,
} from "../../numbers/index.js";
import { readEventBody } from "./event-body.js";

/** Events in a slice: some tens of milliseconds of work. */
const SLICE = 1000;

export class SpendIndex {
  private lastSeq = 0;
  readonly tasks = new Map<string, TaskSpend>();
  private readonly store: Store;

  constructor(store: Store) {
    this.store = store;
  }

  /** Reads the events appended since the last call. */
  refresh(): void {
    this.read();
  }

  /**
   * The same, a slice of the log at a time: `between` is awaited after each but the last, so that a
   * first read of a long log does not keep the server from answering anything else.
   */
  async refreshInSlices(between: () => Promise<void>): Promise<void> {
    while (this.read(SLICE)) await between();
  }

  /** Reads on from where it is, at most `limit` events; whether there may be more. */
  private read(limit?: number): boolean {
    const max = this.store.maxSeq();
    if (max <= this.lastSeq) return false;
    const rows = this.store.rawEvents({
      afterSeq: this.lastSeq,
      types: SPEND_EVENT_TYPES,
      ...(limit !== undefined && { limit }),
    });
    for (const row of rows) {
      const event = readEventBody(row.body);
      if (event === undefined) continue;
      let task = this.tasks.get(row.taskId);
      if (!task) {
        task = emptyTaskSpend(row.taskId);
        this.tasks.set(row.taskId, task);
      }
      foldTaskSpend(task, event);
    }
    const last = rows.at(-1)?.seq ?? 0;
    const more = limit !== undefined && rows.length === limit;
    // An event written since `max` was read may be among the rows: it is folded, and passed over next.
    this.lastSeq = more ? last : Math.max(max, last);
    return more;
  }
}
