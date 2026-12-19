/**
 * Per factory, the verdicts of every scorer, folded from the log and kept up to date by reading
 * only the events appended since the last read (the log is append-only, so nothing read changes).
 * Only the Measure route uses it, so the other views pay nothing for it.
 */
import type { Store } from "../../exec/store.js";
import {
  foldScore,
  SCORE_EVENT_TYPES,
  type NumbersEvent,
  type ScorerTally,
} from "../../numbers/index.js";

export class ScoresIndex {
  private lastSeq = 0;
  /** By scorer slug. */
  readonly scorers = new Map<string, ScorerTally>();

  private readonly store: Store;

  constructor(store: Store) {
    this.store = store;
  }

  /** Reads the events appended since the last call. Returns the new highest sequence number. */
  refresh(): number {
    const max = this.store.maxSeq();
    if (max <= this.lastSeq) return this.lastSeq;
    for (const row of this.store.rawEvents({
      afterSeq: this.lastSeq,
      types: SCORE_EVENT_TYPES,
    })) {
      if (row.seq > max) break;
      let event: NumbersEvent;
      try {
        event = JSON.parse(row.body) as NumbersEvent;
      } catch {
        continue;
      }
      if (
        typeof event !== "object" ||
        event === null ||
        typeof event.time !== "string"
      )
        continue;
      foldScore(this.scorers, { ...event, taskId: event.taskId ?? row.taskId });
    }
    this.lastSeq = max;
    return max;
  }

  get seq(): number {
    return this.lastSeq;
  }
}
