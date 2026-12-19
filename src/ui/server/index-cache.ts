/**
 * Per factory, the numbers of every task, folded from the log and kept up to date by reading only
 * the events appended since the last read (the log is append-only, so nothing read changes).
 */
import type { Store } from "../../exec/store.js";
import {
  emptyFacts,
  emptyStageFacts,
  FACT_EVENT_TYPES,
  foldGateAnswer,
  foldStageEntry,
  foldTaskFacts,
  GATE_ANSWER_EVENT_TYPES,
  STAGE_EVENT_TYPES,
  type GateAnswerFact,
  type NumbersEvent,
  type StageFacts,
  type TaskFacts,
  type TurnCost,
} from "../../numbers/index.js";

/** Every event type the index folds (the numbers of each task and stage, and who answered each gate). */
const INDEX_EVENT_TYPES: readonly string[] = [
  ...new Set([
    ...FACT_EVENT_TYPES,
    ...GATE_ANSWER_EVENT_TYPES,
    ...STAGE_EVENT_TYPES,
  ]),
];

export class FactoryIndex {
  private lastSeq = 0;
  readonly facts = new Map<string, TaskFacts>();
  readonly turns: TurnCost[] = [];
  /** Entries into each stage of the blueprint, over every task (the factory map). */
  readonly stages: StageFacts = emptyStageFacts();
  /** How each gate of this factory was answered, by gate id (the gate table has no `interactive`). */
  readonly gateAnswers = new Map<string, GateAnswerFact>();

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
      types: INDEX_EVENT_TYPES,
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
      if (row.type === "gate.answered") {
        foldGateAnswer(this.gateAnswers, {
          ...event,
          taskId: event.taskId ?? row.taskId,
        });
        continue;
      }
      let facts = this.facts.get(row.taskId);
      if (!facts) {
        facts = emptyFacts(row.taskId);
        this.facts.set(row.taskId, facts);
      }
      foldTaskFacts(facts, event);
      if (row.type === "stage.started")
        foldStageEntry(this.stages, {
          ...event,
          taskId: event.taskId ?? row.taskId,
        });
      if (row.type === "turn.completed") {
        const payload =
          typeof event.payload === "object" && event.payload !== null
            ? (event.payload as Record<string, unknown>)
            : {};
        this.turns.push({
          at: Date.parse(event.time),
          usage: payload["usage"],
        });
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
