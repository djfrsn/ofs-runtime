/**
 * Per factory, the numbers of every task, folded from the log and kept up to date by reading only
 * the events appended since the last read (the log is append-only, so nothing read changes).
 */
import { z } from "zod";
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
import { readEventBody } from "./event-body.js";

/** What the index reads of a `turn.completed` payload: the usage, whatever its shape. */
const turnPayload = z.object({ usage: z.unknown().optional() }).catch({});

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
      const event = readEventBody(row.body);
      if (event === undefined) continue;
      this.fold(row.type, row.taskId, event);
    }
    this.lastSeq = max;
    return max;
  }

  /** Folds one event of the log, of type `type` and task `taskId` as the store records them. */
  private fold(type: string, taskId: string, event: NumbersEvent): void {
    if (type === "gate.answered") {
      foldGateAnswer(this.gateAnswers, {
        ...event,
        taskId: event.taskId ?? taskId,
      });
      return;
    }
    let facts = this.facts.get(taskId);
    if (!facts) {
      facts = emptyFacts(taskId);
      this.facts.set(taskId, facts);
    }
    foldTaskFacts(facts, event);
    if (type === "stage.started")
      foldStageEntry(this.stages, {
        ...event,
        taskId: event.taskId ?? taskId,
      });
    if (type === "turn.completed") {
      this.turns.push({
        at: Date.parse(event.time),
        usage: turnPayload.parse(event.payload).usage,
      });
    }
  }

  get seq(): number {
    return this.lastSeq;
  }

  task(taskId: string): TaskFacts {
    return this.facts.get(taskId) ?? emptyFacts(taskId);
  }
}
