/**
 * Per factory, the numbers of every task, folded from the log and kept up to date by reading only
 * the events appended since the last read (the log is append-only, so nothing read changes).
 */
import { z } from "zod";
import { NEAR_MATCH_EVENTS } from "../../exec/resolution.js";
import type { Store } from "../../exec/store.js";
import { TRACE_LOG_TYPES, type StageTrace } from "../../exec/task-states.js";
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
import { foldNearMatch, type NearMatchFacts } from "./api/near-match-facts.js";
import {
  FINDINGS_EVENT_TYPES,
  foldFindings,
  type GuaranteeRow,
} from "./api/findings-facts.js";
import {
  foldStepIn,
  STEP_IN_EVENT_TYPES,
  type StepInFacts,
} from "./api/step-in-facts.js";
import {
  emptyPulls,
  foldPulls,
  type LoggedPulls,
  PULL_EVENT_TYPES,
} from "./api/pull-log.js";
import { foldTrace } from "./api/states-facts.js";
import {
  DOING_EVENT_TYPES,
  type DoingFacts,
  foldDoing,
} from "./api/doing-facts.js";
import { readEventBody } from "./event-body.js";

/** What the index reads of a `turn.completed` payload: the usage, whatever its shape. */
const turnPayload = z.object({ usage: z.unknown().optional() }).catch({});

/**
 * Every event type the index folds: the numbers of each task and stage, who answered each gate,
 * what was done to a task from outside the factory, what became of its guarantees, its pull
 * requests, the step it is at, and the stages and marks its states come from.
 */
const INDEX_EVENT_TYPES: readonly string[] = [
  ...new Set([
    ...FACT_EVENT_TYPES,
    ...GATE_ANSWER_EVENT_TYPES,
    ...STAGE_EVENT_TYPES,
    ...STEP_IN_EVENT_TYPES,
    ...FINDINGS_EVENT_TYPES,
    ...NEAR_MATCH_EVENTS,
    ...PULL_EVENT_TYPES,
    ...TRACE_LOG_TYPES,
    ...DOING_EVENT_TYPES,
  ]),
];

export class FactoryIndex {
  private lastSeq = 0;
  readonly facts = new Map<string, TaskFacts>();
  readonly turns: TurnCost[] = [];
  /** Entries into each stage of the blueprint, over every task (the Blueprint). */
  readonly stages: StageFacts = emptyStageFacts();
  /** How each gate of this factory was answered, by gate id (the gate table has no `interactive`). */
  readonly gateAnswers = new Map<string, GateAnswerFact>();
  /** What people did to a task from outside the factory, by task id; no entry where nobody did. */
  readonly stepIns = new Map<string, StepInFacts>();
  /** What the last run of a task's guarantees found, by task id; no entry where none ran. */
  readonly guarantees = new Map<string, GuaranteeRow>();
  /** The near match of a task that waits or was confirmed, by task id; no entry for any other. */
  readonly nearMatches = new Map<string, NearMatchFacts>();

  /** What a task's log says of its pull requests, by task id; no entry where it delivered nothing. */
  readonly pulls = new Map<string, LoggedPulls>();

  /** The stages a task has been in and its marks, by task id, for its states. */
  readonly traces = new Map<string, StageTrace>();

  /** What the log says of the step a task is at (`api/doing-facts.ts`), by task id. */
  readonly doing = new Map<string, DoingFacts>();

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
    // Whoever confirms one answers what the factory asked, and steps in no more than at a gate.
    if (!foldNearMatch(this.nearMatches, taskId, event))
      foldStepIn(this.stepIns, taskId, event);
    foldFindings(this.guarantees, taskId, event);
    this.foldPull(type, taskId, event);
    foldTrace(this.traces, taskId, event);
    foldDoing(this.doing, taskId, event);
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

  /** Only a delivery begins an entry: a landing or a merge alone names no pull request. */
  private foldPull(type: string, taskId: string, event: NumbersEvent): void {
    if (!PULL_EVENT_TYPES.includes(type)) return;
    const log = this.pulls.get(taskId) ?? emptyPulls();
    foldPulls(log, event);
    if (type.startsWith("deliver.")) this.pulls.set(taskId, log);
  }

  get seq(): number {
    return this.lastSeq;
  }

  task(taskId: string): TaskFacts {
    return this.facts.get(taskId) ?? emptyFacts(taskId);
  }
}
