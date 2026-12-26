/**
 * Plain records the runtime API returns (no store or executor handles) — a task's summary and a
 * gate's — and finding a task or a gate across every registered factory. A task is found by its
 * id or by its **ticket key** (decision 403). One task's full record is in `task-detail.ts`.
 */
import {
  DELIVER_LOG_TYPES,
  labelsOf,
  taskArtifacts,
  taskDelivery,
  taskOnto,
  taskTarget,
  taskStack,
  type TaskLabels,
} from "../deliver/state.js";
import type { AutonomyPayloadMap } from "../autonomy/types.js";
import type { TaskArtifact } from "../deliver/artifact-types.js";
import type { TaskOnto, TaskStack } from "../deliver/stack-types.js";
import type { TaskDelivery } from "../deliver/types.js";
import type { Actor } from "../exec/actor.js";
import { answererText } from "../exec/answerer.js";
import { attendedHolds } from "../exec/attended.js";
import { branchChoiceOf, type BranchChoiceView } from "../exec/branch-log.js";
import { taskEffort, type TaskEffort } from "../exec/effort.js";
import { factoryState } from "../exec/factory-digest.js";
import type { TaskCause } from "../exec/events/task.js";
import type { FactorySourceRecord } from "../exec/factory-source-types.js";
import { gateHolds } from "../exec/gate-check.js";
import { listedRequest } from "../exec/given-grades.js";
import { waitFields } from "../exec/retry.js";
import type { TaskHold } from "../exec/hold-types.js";
import { GATE_ID_PATTERN, TASK_ID_PATTERN } from "../exec/ids.js";
import {
  waitingNearMatch,
  type NearMatch,
  type TaskResolution,
} from "../exec/resolution.js";
import { answerCommands, type RunTo } from "../exec/run-to.js";
import type { GateMode, OfsEvent, TaskTrigger } from "../exec/events.js";
import type { TaskStates } from "../exec/states-types.js";
import {
  TERMINAL_STATUSES,
  type GateRecord,
  type Store,
  type TaskRecord,
  type TaskStatus,
} from "../exec/store.js";
import type { GateNoteView } from "../exec/gate-note.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import { workEvents } from "../exec/rounds.js";
import { statesField, summaryTypes } from "./summary-states.js";

/**
 * Where the lookups find factories and their stores: the `Runtime` (read-write) or the read-only
 * home of `read.ts`. A structural type, so this module imports neither.
 */
export interface StoreSource {
  factories(): RegisteredFactory[];
  store(entry: RegisteredFactory): Store;
  /**
   * The store of one factory, or undefined when the factory has **no state yet** — a factory
   * registered and never run (`ReadHome.storeOrNone`). State that cannot be read is a throw, not
   * an undefined. A source that creates the store it is asked for (the `Runtime`) leaves this out.
   */
  storeOrNone?(entry: RegisteredFactory): Store | undefined;
  /** The machine config. */
  config(): MachineConfig;
}

/**
 * The store of `entry` for a lookup, or undefined when the factory has no state yet: a task of it
 * can then be named by nothing, and the caller refuses rather than failing on the missing store.
 * A store that exists and cannot be read still throws, with the reason.
 */
export function storeOf(
  source: StoreSource,
  entry: RegisteredFactory,
): Store | undefined {
  return source.storeOrNone === undefined
    ? source.store(entry)
    : source.storeOrNone(entry);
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
   * The ticket key of the task (`ofs run --ticket`, `start_task`).
   * It names the slice of the plan the task is, is shown wherever the task is, and names the task
   * wherever a task id does (decision 403). Absent for a task started without one.
   */
  ticket?: string;
  /** The task's friendly name (`ofs run --name`, `start_task`). Absent for a task without one. */
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  /**
   * What keeps the task where it is until a person acts, read from its log: a gate the
   * executor opened again because its row held an answer the log does not (decision 254), or no
   * agent that may do its next turn. Absent when nothing does.
   */
  holds?: TaskHold[];
  /**
   * SHA-256 of the factory the task runs under, from its log (decision 256). Absent for a
   * task created before 0.2.3 that no process has touched since.
   */
  factoryDigest?: string;
  /**
   * Where the task's factory was read from, from its `task.created` (414): the source, the
   * commit, and for the working tree its branch, how far behind and whether it had uncommitted
   * changes. Absent for a task created before it was recorded.
   */
  factorySource?: FactorySourceRecord;
  /** `waiting_retry`: when it goes on: the next run of its command, or the next try of its agent. */
  retryDueAt?: string;
  /** `waiting_retry`: what it waits for (`waitingText`). */
  waiting?: string;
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
   * The branch the task starts from and lands on, when one was named or chosen for it or its
   * factory declared one (`ofs run --branch`). Absent for a task on the default branch.
   */
  targetBranch?: string;
  /** What a model chose for its branch, and why; only for a task that asked for that (`auto`). */
  branchChoice?: BranchChoiceView;
  /**
   * The reasoning level the task asked for, per role (`ofs run --effort`, `start_task`'s
   * `effort`), read from its log. Absent for a task that asked for none (docs/cli.md).
   */
  effort?: TaskEffort;
  /** The landed task that caused what this one is to mend (`ofs run --caused-by`); else absent. */
  causedBy?: TaskCause;
  /** The stack the task's pull request is in, read from its log. Absent when it is in none. */
  stack?: TaskStack;
  /**
   * The documents the last delivery published on the pull request, and the ones it left out
   * (docs/delivery.md). Absent for a task whose stage publishes none.
   */
  artifacts?: TaskArtifact[];
  /**
   * The automation that started the task, and what for (an item, a due time, a request), read from
   * its `task.created` (docs/execution.md). Absent for a task a person or an agent started.
   */
  trigger?: TaskTrigger;
  /** Who created it, from its `task.created`; absent for a task from before that was recorded. */
  createdBy?: Actor;
  /** The commit that may hold this failed task's work and waits for an answer (docs/cli.md). */
  nearMatch?: NearMatch;
  /**
   * How far the task is in the states its factory names, and its marks (docs/execution.md, "States
   * of a task"). Absent when the factory named none and nobody gave it a mark.
   */
  states?: TaskStates;
  createdAt: string;
  updatedAt: string;
}

/** A gate, with the ticket key and the name of its task. */
export interface GateSummary extends TaskLabels {
  factory: FactoryRef;
  id: string;
  taskId: string;
  stage: string;
  gate: string;
  /** What the human is asked: the gate's `prompt`, or the worker's question for one asked mid-work. */
  question: string;
  /** What the worker presented: the stage outputs; empty for a gate asked mid-work. */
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
  /** `human`, `delegate`, or `approval`: an earlier gate's, which a task's detail names in `approval`. */
  answeredBy?: string;
  approval?: RunTo["approval"];
  /** The delegate that answered, when `answeredBy` is `delegate` (docs/cli.md). */
  delegate?: string;
  /** Who answered, in words: `foreman-bot (delegate)`, or the plain `answeredBy` for a person. */
  answerer?: string;
  /** Who answered, as `gate.answered` records them; given with a task's detail (`task-detail.ts`). */
  actor?: Actor;
  answeredAt?: string;
  /**
   * The note that stands on the gate: who is looking at it, what they are doing, when they said
   * so and whether that is stale by this reader's clock (`ofs gate note`, docs/cli.md). Absent
   * for a gate nobody noted, for one whose note was withdrawn, and for an answered gate: the
   * answer ends the note. A note is not an answer and holds nobody back from answering.
   */
  note?: GateNoteView;
  /** What the gate's policy would have done (docs/autonomy.md); given with a task's detail. */
  assessment?: AutonomyPayloadMap["autonomy.assessed"];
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
    request: listedRequest(task.request),
    status: task.status,
    createdAt: iso(task.createdAt),
    updatedAt: iso(task.updatedAt),
  };
  if (task.entryStage !== undefined) out.entryStage = task.entryStage;
  if (task.failureReason !== undefined) out.failureReason = task.failureReason;
  const factory = factoryState(store, task.id);
  const { digest } = factory;
  const holds = taskHolds(store, task);
  if (holds.length > 0) out.holds = holds;
  if (digest !== undefined) out.factoryDigest = digest;
  Object.assign(out, waitFields(store, task));
  if (task.resolved !== undefined) out.resolved = task.resolved;
  Object.assign(out, labelsOf(task));
  if (task.factorySource !== undefined) out.factorySource = task.factorySource;
  if (task.trigger !== undefined) out.trigger = task.trigger;
  // From the log, not from a column: there is no cache of a delivery (decision 295). One read
  // answers all of them: the pull request, the task this one is on top of, its stack, the effort it
  // asked for, which is written with `task.created`, and its states.
  const events = store.eventsOf(task.id, summaryTypes(factory));
  Object.assign(out, statesField(store, task, factory, events));
  // Of a round on a new branch, only what it delivered: the pull request before is spent.
  const work = workEvents(store, task.id, DELIVER_LOG_TYPES);
  const delivery = taskDelivery(work);
  if (delivery !== undefined) out.delivery = delivery;
  const onto = taskOnto(work);
  if (onto !== undefined) out.onto = onto;
  Object.assign(out, branchFields(work));
  const effort = taskEffort(events);
  if (Object.keys(effort).length > 0) out.effort = effort;
  const stack = taskStack(work);
  if (stack !== undefined) out.stack = stack;
  const artifacts = taskArtifacts(work);
  if (artifacts.length > 0) out.artifacts = artifacts;
  const nearMatch = waitingNearMatch(store, task);
  if (nearMatch !== undefined) out.nearMatch = nearMatch;
  return Object.assign(out, createdFields(events));
}

/** The branch the task starts from and lands on, and what a model chose, from its log. */
function branchFields(
  events: readonly OfsEvent[],
): Pick<TaskSummary, "targetBranch" | "branchChoice"> {
  const targetBranch = taskTarget(events);
  const branchChoice = branchChoiceOf(events);
  return {
    ...(targetBranch !== undefined && { targetBranch }),
    ...(branchChoice !== undefined && { branchChoice }),
  };
}

type CreatedFields = Pick<TaskSummary, "createdBy" | "causedBy">;

/** Who created the task, and the task that caused it, from its `task.created` among `events`. */
function createdFields(events: readonly OfsEvent[]): CreatedFields {
  const created = events.find((e) => e.type === "task.created");
  if (created?.type !== "task.created") return {};
  const { actor, causedBy } = created.payload;
  return {
    ...(actor !== undefined && { createdBy: actor }),
    ...(causedBy !== undefined && { causedBy }),
  };
}

/** What keeps an unfinished task where it is until a person acts (none for a finished one). */
export function taskHolds(store: Store, task: TaskRecord): TaskHold[] {
  if (TERMINAL_STATUSES.includes(task.status)) return [];
  return [...gateHolds(store, task.id), ...attendedHolds(store, task.id)];
}

/** The ticket key of a task; undefined when it carries none. */
export function storedTicket(store: Store, taskId: string): string | undefined {
  return store.getTask(taskId)?.ticket;
}

/** The ticket key and the friendly name of a task. */
export function storedLabels(store: Store, taskId: string): TaskLabels {
  return labelsOf(store.getTask(taskId) ?? {});
}

export function gateSummary(
  entry: RegisteredFactory,
  gate: GateRecord,
  now: number,
  /** The ticket key and the name of the gate's task, when the caller has read them. */
  labels: TaskLabels = {},
  /** The note that stands on the gate, when the caller has read it. */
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
  Object.assign(out, labelsOf(labels));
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

/** Each task found with the factory it is in, to name them all in a refusal. */
function taskList(found: readonly (Located & { task: TaskRecord })[]): string {
  return found
    .map((f) => `${f.task.id} in ${f.entry.name} (${f.entry.id})`)
    .join(", ");
}

/** The refusal for a name no task of `where` carries, also when that factory has no state yet. */
export function noTaskNamed(named: string, where: string): LookupError {
  return new LookupError(
    `${JSON.stringify(named)} names no task of ${where}: it is not a task id (task ids look like t-k3m9qa) and no task of that factory carries it as a ticket key`,
  );
}

/**
 * The task of **one** factory's store that `named` names: a task id, or a ticket key exactly one
 * of its tasks carries (decision 403). `where` names the factory in the refusals. For the
 * commands that act on one chosen factory (`ofs verify --factory`, `ofs score`, `ofs improve
 * --task`, `ofs run --onto`) and for every CLI command whose current directory chooses one; the
 * readers that take no factory at all (the MCP tools, the control room) use `locateTask`.
 */
export function taskNamed(
  store: Store,
  named: string,
  where: string,
): TaskRecord {
  if (TASK_ID_PATTERN.test(named)) {
    const task = store.getTask(named);
    if (task === undefined)
      throw new LookupError(`no task ${named} in ${where}`);
    return task;
  }
  const found = store.listTasks({ ticket: named });
  const [hit, ...others] = found;
  if (hit === undefined) throw noTaskNamed(named, where);
  if (others.length > 0) {
    throw new LookupError(
      `${found.length} tasks of ${where} carry the ticket key ${JSON.stringify(named)}, so it names none of them: ${found.map((t) => t.id).join(", ")}. Name the one you mean by its task id`,
    );
  }
  return hit;
}

/**
 * The factory holding the task a person named, looked up across every registered factory. The
 * name is a **task id** when it fits the task id pattern (`t-` and 4 to 16 lower-case letters or digits) and
 * a **ticket key** otherwise, which is the whole of the rule telling the two apart: a key shaped
 * like a task id is refused at `ofs run` (decision 403). A key several tasks carry names none
 * of them, and the refusal lists them.
 */
export function locateTask(
  runtime: StoreSource,
  named: string,
): Located & { task: TaskRecord } {
  if (!TASK_ID_PATTERN.test(named)) return byTicket(runtime, named);
  const found = stores(runtime).flatMap((l) => {
    const task = l.store.getTask(named);
    return task === undefined ? [] : [{ ...l, task }];
  });
  const [hit, ...others] = found;
  if (hit === undefined)
    throw new LookupError(`no task ${named} in any registered factory`);
  if (others.length > 0) throw ambiguous("task", named, found);
  return hit;
}

/** The one task of the registered factories that carries `key`, or a usage error saying why not. */
function byTicket(
  runtime: StoreSource,
  key: string,
): Located & { task: TaskRecord } {
  const found = stores(runtime).flatMap((l) =>
    l.store.listTasks({ ticket: key }).map((task) => ({ ...l, task })),
  );
  const [hit, ...others] = found;
  if (hit === undefined) {
    throw new LookupError(
      `${JSON.stringify(key)} names no task: it is not a task id (task ids look like t-k3m9qa) and no task of a registered factory carries it as a ticket key (ofs run --ticket)`,
    );
  }
  if (others.length > 0) {
    throw new LookupError(
      `${found.length} tasks carry the ticket key ${JSON.stringify(key)}, so it names none of them: ${taskList(found)}. Name the one you mean by its task id`,
    );
  }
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
