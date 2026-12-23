/**
 * Plain records the runtime API returns (no store or executor handles) — a task's summary and a
 * gate's — and finding a task or a gate across every registered factory. A task is found by its
 * id or by its **ticket key** (decision 403). One task's full record is in `task-detail.ts`.
 */
import {
  DELIVER_LOG_TYPES,
  taskArtifacts,
  taskDelivery,
  taskLabels,
  taskOnto,
  taskStack,
  taskTicket,
  type TaskLabels,
} from "../deliver/state.js";
import type { AutonomyPayloadMap } from "../autonomy/types.js";
import type { TaskArtifact } from "../deliver/artifact-types.js";
import type { TaskOnto, TaskStack } from "../deliver/stack-types.js";
import type { TaskDelivery } from "../deliver/types.js";
import type { Actor } from "../exec/actor.js";
import { answererText } from "../exec/answerer.js";
import { taskEffort, type TaskEffort } from "../exec/effort.js";
import {
  factoryHolds,
  factoryState,
  type FactoryState,
} from "../exec/factory-digest.js";
import type { FactorySourceRecord } from "../exec/factory-source-types.js";
import { gateHolds } from "../exec/gate-check.js";
import { waitingText } from "../exec/retry.js";
import type { TaskHold } from "../exec/hold-types.js";
import { GATE_ID_PATTERN, TASK_ID_PATTERN } from "../exec/ids.js";
import type { TaskResolution } from "../exec/resolution.js";
import { noteFlag, type RunTo } from "../exec/run-to.js";
import type { GateMode, OfsEvent, TaskTrigger } from "../exec/events.js";
import {
  TERMINAL_STATUSES,
  type GateRecord,
  type Store,
  type TaskRecord,
  type TaskStatus,
} from "../exec/store.js";
import type { GateNoteView } from "../exec/gate-note.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";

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
  /** The machine config; a reader takes the staleness limit of gate notes from it. */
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
   * The ticket key of the task, read from its `task.created` (`ofs run --ticket`, `start_task`).
   * It names the slice of the plan the task is, is shown wherever the task is, and names the task
   * wherever a task id does (decision 403). Absent for a task started without one.
   */
  ticket?: string;
  /** The task's friendly name (`ofs run --name`, `start_task`). Absent for a task without one. */
  name?: string;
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
  /**
   * Where the task's factory was read from, from its `task.created` (414): the source, the
   * commit, and for the working tree its branch, how far behind and whether it had uncommitted
   * changes. Absent for a task created before it was recorded.
   */
  factorySource?: FactorySourceRecord;
  /** `waiting_retry`: when the next run of the waiting command stage is due. */
  retryDueAt?: string;
  /** `waiting_retry`: what the command stage says it waits for (`waitingText`). */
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
  /**
   * The poll trigger that started the task: its automation and the key of the item, read from
   * its `task.created` (docs/execution.md). Absent for a task a person or an agent started.
   */
  trigger?: TaskTrigger;
  /** Who created it, from its `task.created`; absent for a task from before that was recorded. */
  createdBy?: Actor;
  createdAt: string;
  updatedAt: string;
}

export interface GateSummary {
  factory: FactoryRef;
  id: string;
  taskId: string;
  /** The ticket key of the gate's task, beside its id; absent when the task carries none. */
  ticket?: string;
  /** The friendly name of the gate's task; absent when the task carries none. */
  name?: string;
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
  const waiting = waitingText(store, task);
  if (waiting !== undefined) out.waiting = waiting;
  if (task.resolved !== undefined) out.resolved = task.resolved;
  // From the log, not from a column: there is no cache of a delivery (decision 295). One read
  // answers all of them: the ticket key and the name, the pull request, the task this one is on
  // top of, its stack, and the effort it asked for — `task.created` is among the types read, and
  // the key, the name and the effort are written with it.
  const events = store.eventsOf(task.id, DELIVER_LOG_TYPES);
  Object.assign(out, taskLabels(events));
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
  return Object.assign(out, createdFields(events));
}

type CreatedFields = Pick<
  TaskSummary,
  "factorySource" | "trigger" | "createdBy"
>;

/**
 * What the task's `task.created` among `events` says of where it came from: where its factory
 * was read from (414), the poll trigger that started it and who created it.
 */
function createdFields(events: readonly OfsEvent[]): CreatedFields {
  const out: CreatedFields = {};
  const created = events.find((e) => e.type === "task.created");
  if (created?.type !== "task.created") return out;
  if (created.payload.factorySource !== undefined)
    out.factorySource = created.payload.factorySource;
  if (created.payload.trigger !== undefined)
    out.trigger = created.payload.trigger;
  if (created.payload.actor !== undefined)
    out.createdBy = created.payload.actor;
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

/** An argument quoted for a POSIX shell, unless it needs no quoting. */
function quote(s: string): string {
  return /^[A-Za-z0-9_.:-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`;
}

/** `ofs answer` commands for a gate. Arguments are quoted for a POSIX shell when needed. */
function answerCommands({ id, gate, answers }: GateRecord): string[] {
  if (answers && answers.length > 0)
    return answers.map(
      (a) => `ofs answer ${id} ${quote(a)}${noteFlag(gate, a)}`,
    );
  return [`ofs answer ${id} --text "<your answer>"`];
}

/** The ticket key of a task, read from its `task.created`; undefined when it carries none. */
export function storedTicket(store: Store, taskId: string): string | undefined {
  return taskTicket(store.eventsOf(taskId, ["task.created"]));
}

/** The ticket key and the friendly name of a task, read from its `task.created`. */
export function storedLabels(store: Store, taskId: string): TaskLabels {
  return taskLabels(store.eventsOf(taskId, ["task.created"]));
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
  if (labels.ticket !== undefined) out.ticket = labels.ticket;
  if (labels.name !== undefined) out.name = labels.name;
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
  const found = store
    .listTasks()
    .filter((t) => storedTicket(store, t.id) === named);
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
  // A key is not a column of the task table: each task's `task.created` is read, which is one
  // small query by type, and only when the word a person typed is not a task id.
  const found = stores(runtime).flatMap((l) =>
    l.store
      .listTasks()
      .filter((task) => storedTicket(l.store, task.id) === key)
      .map((task) => ({ ...l, task })),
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
