/**
 * Per factory, the numbers of every task, folded from the log and kept up to date by reading only
 * the events appended since the last read (the log is append-only, so nothing read changes).
 */
import type { Store } from '../../exec/store.js';
import { emptyFacts, FACT_EVENT_TYPES, foldTaskFacts, type NumbersEvent, type TaskFacts, type TurnCost } from '../../numbers/index.js';

export class FactoryIndex {
  private lastSeq = 0;
  readonly facts = new Map<string, TaskFacts>();
  readonly turns: TurnCost[] = [];

  constructor(private readonly store: Store) {}

  /** Reads the events appended since the last call. Returns the new highest sequence number. */
  refresh(): number {
    const max = this.store.maxSeq();
    if (max <= this.lastSeq) return this.lastSeq;
    for (const row of this.store.rawEvents({ afterSeq: this.lastSeq, types: FACT_EVENT_TYPES })) {
      if (row.seq > max) break;
      let event: NumbersEvent;
      try {
        event = JSON.parse(row.body) as NumbersEvent;
      } catch {
        continue;
      }
      if (typeof event !== 'object' || event === null || typeof event.time !== 'string') continue;
      let facts = this.facts.get(row.taskId);
      if (!facts) {
        facts = emptyFacts(row.taskId);
        this.facts.set(row.taskId, facts);
      }
      foldTaskFacts(facts, event);
      if (row.type === 'turn.completed') {
        const payload = typeof event.payload === 'object' && event.payload !== null ? (event.payload as Record<string, unknown>) : {};
        this.turns.push({ at: Date.parse(event.time), usage: payload.usage });
      }
    }
    this.lastSeq = max;
    return max;
  }

  get seq(): number {
    return this.lastSeq;
  }

  task(taskId: string): TaskFacts {
    return this.facts.get(taskId) ?? emptyFacts(taskId);
  }
}
