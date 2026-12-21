/**
 * Plain records the runtime API returns (no store or executor handles), and finding a task or
 * gate id across every registered factory.
 */
import {
  DELIVER_LOG_TYPES,
  taskArtifacts,
  taskDelivery,
  taskOnto,
  taskStack,
} from "../deliver/state.js";
import type { TaskArtifact } from "../deliver/artifact-types.js";
import type { TaskOnto, TaskStack } from "../deliver/stack-types.js";
import type { TaskDelivery } from "../deliver/types.js";
import { answererText } from "../exec/answerer.js";
import { taskEffort, type TaskEffort } from "../exec/effort.js";
import {
  factoryHolds,
  factoryState,
  type FactoryState,
} from "../exec/factory-digest.js";
import { gateHolds } from "../exec/gate-check.js";
import type { TaskHold } from "../exec/hold-types.js";
import { storedDocuments, type DocumentVersion } from "../documents/log.js";
import { FINALLY_LOG_TYPES, lastEnd } from "../exec/finally-steps.js";
import { GATE_ID_PATTERN, TASK_ID_PATTERN } from "../exec/ids.js";
import { taskWorkspacePath } from "../exec/home.js";
import { phaseStage, type Frame, type Phase } from "../exec/position.js";
import type { TaskResolution } from "../exec/resolution.js";
import type { GateMode } from "../exec/events.js";
import {
  TERMINAL_STATUSES,
  type GateRecord,
  type Store,
  type TaskRecord,
  type TaskStatus,
} from "../exec/store.js";
import { sumTurnCosts, type TurnCostTotals } from "../exec/turn-cost.js";
import {
  gateNoteView,
  type GateNoteView,
  type StaleMinutes,
} from "../exec/gate-note.js";
import type { Json } from "../model/types.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { taskWorktrees, type TaskWorktree } from "../registry/worktrees.js";

/**
 * Where the lookups find factories and their stores: the `Runtime` (read-write) or the read-only
 * home of `read.ts`. A structural type, so this module imports neither.
 */
export interface StoreSource {
  factories(): RegisteredFactory[];
  store(entry: RegisteredFactory): Store;
  /** The machine config; a reader takes the staleness limit of gate notes from it. */
  config(): MachineConfig;
}

/** How old a gate's note may be on this machine before every reader shows it as stale. */
export function noteStaleMinutes(source: StoreSource): number {
  return source.config().gateNotes.staleMinutes;
}

/** An unknown or ambiguous task or gate id (a usage error). */
export class LookupError extends Error {}

export interface FactoryRef {
  id: string;
  name: string;
}

export interface TaskSummary {
  factory: FactoryRef;
  id: string;
  request: string;
  status: TaskStatus;
  entryStage?: string;
  failureReason?: string;
  /**
   * What keeps the task where it is until a person acts, read from its log: a gate the
   * executor opened again because its row held an answer the log does not (decision 254),
   * or a change of the factory's files not accepted yet (decision 257). Absent when
   * nothing does.
   */
  holds?: TaskHold[];
  /**
   * SHA-256 of the factory the task runs under, from its log (decision 256). Absent for a
   * task created before 0.2.3 that no process has touched since.
   */
  factoryDigest?: string;
  /** `waiting_retry`: when the next run of the waiting command stage is due. */
  retryDueAt?: string;
  /**
   * What a person recorded when they finished a failed or cancelled task by hand
   * (`ofs resolve`, 335). The status stays `failed` or `cancelled`. Absent for a task
   * nobody resolved, and for one that was retried after a resolution.
   */
  resolved?: TaskResolution;
  /**
   * The pull request the task delivered, read from its log (docs/delivery.md). Absent for a task
   * whose factory delivers nothing, or that has not delivered yet.
   */
  delivery?: TaskDelivery;
  /**
   * The task this one was started on top of (`ofs run --onto`), with that task's branch. Absent
   * for a task that stands on its own (docs/delivery.md).
   */
  onto?: TaskOnto;
  /**
   * The reasoning level the task asked for, per role (`ofs run --effort`, `start_task`'s
   * `effort`), read from its log. Absent for a task that asked for none (docs/cli.md).
   */
  effort?: TaskEffort;
  /**
   * The stack the task's pull request is in, read from its log. Absent when it is in none.
   */
  stack?: TaskStack;
  /**
   * The documents the last delivery published on the pull request, and the ones it left out
   * (docs/delivery.md). Absent for a task whose stage publishes none.
   */
  artifacts?: TaskArtifact[];
  createdAt: string;
  updatedAt: string;
}

/** One run of an `x-ofs.finally` step, as `ofs show` and the control room report it. */
interface FinallyStepSummary {
  name: string;
  /** The end the run belongs to. */
  end: string;
  result: "success" | "fail" | "timeout" | "not-started" | "started";
  exitCode?: number | null;
  /** Why it did not succeed; absent for a step that succeeded. */
  reason?: string;
}

export interface GateSummary {
  factory: FactoryRef;
  id: string;
  taskId: string;
  stage: string;
  gate: string;
  /** What the human is asked (the gate's `prompt`). */
  question: string;
  /** What the worker presented: the stage outputs, or its question for a gate asked mid-work. */
  presented: string;
  /** The gate's `outputs`: the expected response. */
  expectedOutputs: string;
  /** `x-ofs.answers`, when the gate restricts the answer. */
  answers?: string[];
  mode: GateMode;
  status: "open" | "answered";
  openedAt: string;
  ageSeconds: number;
  /** The exact commands that answer the gate (one per allowed answer). */
  answerCommands: string[];
  choice?: string;
  text?: string;
  /** The kind of answerer: `human` for a person, `delegate` for a delegate of one. */
  answeredBy?: string;
  /** The delegate that answered, when `answeredBy` is `delegate` (docs/cli.md). */
  delegate?: string;
  /** Who answered, in words: `foreman-bot (delegate)`, or the plain `answeredBy` for a person. */
  answerer?: string;
  answeredAt?: string;
  /**
   * The note that stands on the gate: who is looking at it, what they are doing, when they said
   * so and whether that is stale by this reader's clock (`ofs gate note`, docs/cli.md). Absent
   * for a gate nobody noted, for one whose note was withdrawn, and for an answered gate: the
   * answer ends the note. A note is not an answer and holds nobody back from answering.
   */
  note?: GateNoteView;
}

interface TaskPosition {
  /** Scope names from the root down. */
  scopes: string[];
  /** Step machine phase: edges, enter, turn, checks, gates, wait, done. */
  phase: Phase["kind"];
  /** The stage the phase concerns, when there is one. */
  stage?: string;
}

export interface TaskDetail extends TaskSummary {
  position: TaskPosition;
  openGates: GateSummary[];
  gates: GateSummary[];
  /** Latest accepted outputs per stage. */
  outputs: Record<string, { visit: number; outputs: Json }>;
  visits: Record<string, number>;
  result?: Json;
  /** The task's workspace folder. */
  workspace: string;
  /** The task's git worktrees: repository, branch, worktree path, base and head commits. */
  repositories: TaskWorktree[];
  /** The newest version of each document attached to the task (docs/execution.md). */
  documents: DocumentVersion[];
  /** `x-ofs.finally` steps of the task's end that did not succeed (empty when all did). */
  finallyProblems: FinallyStepSummary[];
  /**
   * What the task's agent turns cost: what the adapters reported, what the runtime estimated for
   * turns that reported none, and how many turns reported neither. Absent when the caller asked
   * for no transcript cost (`TaskDetailOptions.transcriptCost`).
   */
  cost?: TurnCostTotals;
}

const iso = (ms: number) => new Date(ms).toISOString();

export function factoryRef(entry: RegisteredFactory): FactoryRef {
  return { id: entry.id, name: entry.name };
}

export function taskSummary(
  entry: RegisteredFactory,
  task: TaskRecord,
  store: Store,
): TaskSummary {
  const out: TaskSummary = {
    factory: factoryRef(entry),
    id: task.id,
    request: task.request,
    status: task.status,
    createdAt: iso(task.createdAt),
    updatedAt: iso(task.updatedAt),
  };
  if (task.entryStage !== undefined) out.entryStage = task.entryStage;
  if (task.failureReason !== undefined) out.failureReason = task.failureReason;
  const state = factoryState(store, task.id);
  const holds = taskHolds(store, task, state);
  if (holds.length > 0) out.holds = holds;
  if (state.digest !== undefined) out.factoryDigest = state.digest;
  if (task.retryDueAt !== undefined) out.retryDueAt = iso(task.retryDueAt);
  if (task.resolved !== undefined) out.resolved = task.resolved;
  // From the log, not from a column: there is no cache of a delivery (decision 295). One read
  // answers all of them: the pull request, the task this one is on top of, its stack, and the
  // effort it asked for (`task.created` is in that list).
  const events = store.eventsOf(task.id, DELIVER_LOG_TYPES);
  const delivery = taskDelivery(events);
  if (delivery !== undefined) out.delivery = delivery;
  const onto = taskOnto(events);
  if (onto !== undefined) out.onto = onto;
  const effort = taskEffort(events);
  if (Object.keys(effort).length > 0) out.effort = effort;
  const stack = taskStack(events);
  if (stack !== undefined) out.stack = stack;
  const artifacts = taskArtifacts(events);
  if (artifacts.length > 0) out.artifacts = artifacts;
  return out;
}

/** What keeps an unfinished task where it is until a person acts (none for a finished one). */
export function taskHolds(
  store: Store,
  task: TaskRecord,
  state?: FactoryState,
): TaskHold[] {
  if (TERMINAL_STATUSES.includes(task.status)) return [];
  return [
    ...gateHolds(store, task.id),
    ...factoryHolds(state ?? factoryState(store, task.id)),
  ];
}

/**
 * The `x-ofs.finally` steps of the task's last end that did not succeed, from the log: a step
 * that failed, timed out or could not be started, and one that started and has no end (the
 * process died while it ran, and it is not run again). A failed cleanup is not silent.
 */
function finallyProblems(store: Store, taskId: string): FinallyStepSummary[] {
  // The task page is polled, so this reads the few types that decide it, not the whole log.
  const events = store.eventsOf(taskId, FINALLY_LOG_TYPES);
  const end = lastEnd(events);
  if (end === undefined) return [];
  const out = new Map<string, FinallyStepSummary>();
  for (const event of events) {
    if (event.type === "finally.started" && event.payload.endSeq === end.seq) {
      out.set(event.payload.step, {
        name: event.payload.step,
        end: end.end,
        result: "started",
        reason:
          "the step started and has no end in the log: the process died while it ran, and the runtime does not run it again",
      });
    } else if (
      event.type === "finally.ended" &&
      event.payload.endSeq === end.seq
    ) {
      if (event.payload.result === "success") out.delete(event.payload.step);
      else {
        const step: FinallyStepSummary = {
          name: event.payload.step,
          end: end.end,
          result: event.payload.result,
          exitCode: event.payload.exitCode,
        };
        if (event.payload.reason !== undefined)
          step.reason = event.payload.reason;
        out.set(event.payload.step, step);
      }
    }
  }
  return [...out.values()];
}

/** An argument quoted for a POSIX shell, unless it needs no quoting. */
function quote(s: string): string {
  return /^[A-Za-z0-9_.:-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/** `ofs answer` commands for a gate. Arguments are quoted for a POSIX shell when needed. */
function answerCommands(gate: Pick<GateRecord, "id" | "answers">): string[] {
  if (gate.answers && gate.answers.length > 0)
    return gate.answers.map((a) => `ofs answer ${gate.id} ${quote(a)}`);
  return [`ofs answer ${gate.id} --text "<your answer>"`];
}

export function gateSummary(
  entry: RegisteredFactory,
  gate: GateRecord,
  now: number,
  note?: GateNoteView,
): GateSummary {
  const out: GateSummary = {
    factory: factoryRef(entry),
    id: gate.id,
    taskId: gate.taskId,
    stage: gate.stage,
    gate: gate.gate,
    question: gate.prompt,
    presented: gate.presented,
    expectedOutputs: gate.expectedOutputs,
    mode: gate.mode,
    status: gate.status,
    openedAt: iso(gate.createdAt),
    ageSeconds: Math.max(0, Math.round((now - gate.createdAt) / 1000)),
    answerCommands: answerCommands(gate),
  };
  if (gate.answers !== undefined) out.answers = gate.answers;
  if (gate.choice !== undefined) out.choice = gate.choice;
  if (gate.text !== undefined) out.text = gate.text;
  if (gate.answeredBy !== undefined) {
    out.answeredBy = gate.answeredBy;
    out.answerer = answererText(gate.answeredBy, gate.delegate);
  }
  if (gate.delegate !== undefined) out.delegate = gate.delegate;
  if (gate.answeredAt !== undefined) out.answeredAt = iso(gate.answeredAt);
  if (note !== undefined) out.note = note;
  return out;
}

/** What a caller of `taskDetail` (and of `getTask`, which passes them on) may choose. */
export interface TaskDetailOptions {
  /** `false` skips the cost sum, which reads every turn's full transcript. */
  transcriptCost?: boolean;
  /** The machine's limit for a gate's note; the default of `gate-note-types.ts` without it. */
  noteStaleMinutes?: StaleMinutes;
  /**
   * The reader's clock in ms, for gate ages and the staleness of a gate's note. The store's own
   * clock without it; a server that answers several endpoints from one clock passes that clock,
   * so the note it shows on a task page is as stale as the one it shows in the inbox.
   */
  now?: number;
}

/**
 * A task's detail. `transcriptCost: false` skips the cost sum, which reads every turn's full
 * transcript (the control room computes cost from the events instead).
 */
export function taskDetail(
  entry: RegisteredFactory,
  store: Store,
  task: TaskRecord,
  options: TaskDetailOptions = {},
): TaskDetail {
  const position = store.getPosition(task.id);
  const stale = options.noteStaleMinutes;
  const now = options.now ?? store.now();
  // Only an open gate can carry a note (the answer ends it), so an answered one is not read for.
  const gates = store
    .listGates({ taskId: task.id })
    .map((g) =>
      gateSummary(
        entry,
        g,
        now,
        g.status === "open" ? gateNoteView(store, g, now, stale) : undefined,
      ),
    );
  const stage = phaseStage(position.phase);
  const taskPosition: TaskPosition = {
    scopes: position.stack.map((f: Frame) => f.scope),
    phase: position.phase.kind,
  };
  if (stage !== undefined) taskPosition.stage = stage;
  const detail: TaskDetail = {
    ...taskSummary(entry, task, store),
    position: taskPosition,
    // A gate of a finished task (cancelled at the gate, for example) can no longer be answered.
    openGates: TERMINAL_STATUSES.includes(task.status)
      ? []
      : gates.filter((g) => g.status === "open"),
    gates,
    outputs: store.outputs(task.id),
    visits: store.visits(task.id),
    workspace: taskWorkspacePath(store.paths, task.id),
    repositories: taskWorktrees(taskWorkspacePath(store.paths, task.id)),
    documents: storedDocuments(store, task.id),
    finallyProblems: finallyProblems(store, task.id),
  };
  if (task.result !== undefined) detail.result = task.result;
  if (options.transcriptCost === false) return detail;
  detail.cost = sumTurnCosts(store.turns(task.id).map((turn) => turn.usage));
  return detail;
}

export interface Located {
  entry: RegisteredFactory;
  store: Store;
}

function stores(runtime: StoreSource): Located[] {
  return runtime
    .factories()
    .map((entry) => ({ entry, store: runtime.store(entry) }));
}

function ambiguous(kind: string, id: string, found: Located[]): LookupError {
  return new LookupError(
    `${kind} ${id} exists in several factories: ${found.map((f) => `${f.entry.name} (${f.entry.id})`).join(", ")}`,
  );
}

/** The factory holding task `taskId`, looked up across every registered factory. */
export function locateTask(
  runtime: StoreSource,
  taskId: string,
): Located & { task: TaskRecord } {
  if (!TASK_ID_PATTERN.test(taskId))
    throw new LookupError(
      `${JSON.stringify(taskId)} is not a task id (task ids look like t-k3m9qa)`,
    );
  const found = stores(runtime).flatMap((l) => {
    const task = l.store.getTask(taskId);
    return task === undefined ? [] : [{ ...l, task }];
  });
  const [hit, ...others] = found;
  if (hit === undefined)
    throw new LookupError(`no task ${taskId} in any registered factory`);
  if (others.length > 0) throw ambiguous("task", taskId, found);
  return hit;
}

/** The factory holding gate `gateId`, looked up across every registered factory. */
export function locateGate(
  runtime: StoreSource,
  gateId: string,
): Located & { gate: GateRecord } {
  if (!GATE_ID_PATTERN.test(gateId))
    throw new LookupError(
      `${JSON.stringify(gateId)} is not a gate id (gate ids look like g-x7cw2p)`,
    );
  const found = stores(runtime).flatMap((l) => {
    const gate = l.store.getGate(gateId);
    return gate === undefined ? [] : [{ ...l, gate }];
  });
  const [hit, ...others] = found;
  if (hit === undefined)
    throw new LookupError(`no gate ${gateId} in any registered factory`);
  if (others.length > 0) throw ambiguous("gate", gateId, found);
  return hit;
}

export function allStores(runtime: StoreSource): Located[] {
  return stores(runtime);
}

/** Open gates that can still be answered: those of tasks that have not finished. */
export function answerableGates(store: Store): GateRecord[] {
  return store.listGates({ status: "open" }).filter((g) => {
    const task = store.getTask(g.taskId);
    return task !== undefined && !TERMINAL_STATUSES.includes(task.status);
  });
}
