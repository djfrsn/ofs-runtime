/**
 * Per factory, what the Metrics page needs of every task, folded from the log and kept up to date
 * by reading only the events appended since the last read (the log is append-only, so nothing
 * read changes). Only the Metrics route uses it, so the other views pay nothing for it.
 */
import type { Store } from "../../exec/store.js";
import {
  emptyTaskNumbers,
  foldTaskNumbers,
  REPORT_EVENT_TYPES,
  type NumbersOptions,
  type TaskNumbers,
} from "../../numbers/index.js";
import { readEventBody } from "./event-body.js";

export class NumbersIndex {
  private lastSeq = 0;
  readonly tasks = new Map<string, TaskNumbers>();
  private readonly store: Store;
  private readonly options: NumbersOptions;

  /**
   * `options.workspaceOf` says where each task's workspace is, so a refused tool call is grouped
   * by whether it aimed inside it — the very thing the improvement report is told (decision 190).
   */
  constructor(store: Store, options: NumbersOptions = {}) {
    this.store = store;
    this.options = options;
  }

  /** Reads the events appended since the last call. Returns the new highest sequence number. */
  refresh(): number {
    const max = this.store.maxSeq();
    if (max <= this.lastSeq) return this.lastSeq;
    for (const row of this.store.rawEvents({
      afterSeq: this.lastSeq,
      types: REPORT_EVENT_TYPES,
    })) {
      if (row.seq > max) break;
      const event = readEventBody(row.body);
      if (event === undefined) continue;
      let numbers = this.tasks.get(row.taskId);
      if (!numbers) {
        numbers = emptyTaskNumbers(row.taskId);
        this.tasks.set(row.taskId, numbers);
      }
      foldTaskNumbers(numbers, event, this.options);
    }
    this.lastSeq = max;
    return max;
  }

  get seq(): number {
    return this.lastSeq;
  }
}
