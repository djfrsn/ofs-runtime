/**
 * The JSON the control room's server sends and its page reads. Types only: the server imports
 * them with `import type`, the page compiles them away. Times are ISO 8601 strings; `now` in
 * every response is the server's clock, which the page uses for ages (so a test clock works).
 */

export type TaskStatus = 'queued' | 'running' | 'waiting_gate' | 'completed' | 'failed' | 'cancelled';

export interface FactoryRefView {
  id: string;
  name: string;
}

/** Cost the agents reported. `usd: null` means no turn reported one; `notReported` counts the turns that did not. */
export interface CostView {
  usd: number | null;
  reported: number;
  notReported: number;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface GateView {
  factory: FactoryRefView;
  id: string;
  taskId: string;
  /** First line of the task's request. */
  taskTitle: string;
  stage: string;
  gate: string;
  question: string;
  presented: string;
  expectedOutputs: string;
  answers?: string[];
  mode: 'requested' | 'completion';
  openedAt: string;
  /** The exact `ofs answer` commands (one per allowed answer, or one with free text). */
  answerCommands: string[];
}

export interface FailedTaskView {
  factory: FactoryRefView;
  id: string;
  title: string;
  failureReason?: string;
  /** When the task entered `failed`. */
  since?: string;
}

export interface FactoryCardView {
  id: string;
  name: string;
  repositories: string[];
  counts: Record<TaskStatus, number>;
  openGates: number;
  cost: { today: CostView; week: CostView };
  /** Registered, but no task was ever created in it (it has no state store yet). */
  fresh?: boolean;
}

export interface FactoryProblemView {
  id: string;
  name: string;
  kind: 'missing' | 'schema' | 'identity' | 'error';
  message: string;
}

export interface MachineView {
  slotsUsed: number;
  limit: number;
  /** An `ofs start` process holds the lock and its heartbeat is fresh. */
  runtimeAlive: boolean;
}

export interface OverviewResponse {
  now: string;
  machine: MachineView;
  /** Open gates of every factory, oldest first. */
  gates: GateView[];
  /** Failed tasks of every factory, most recent failure first. */
  failed: FailedTaskView[];
  factories: FactoryCardView[];
  /** Registered factories whose state cannot be read (none yet, a newer schema, ...). */
  problems: FactoryProblemView[];
  /** Number of registered factories (readable or not). */
  registered: number;
  /** Tasks queued in all factories. */
  queued: number;
}

/** One commit the runtime made for a task, with the paths it changed. */
export interface CommitView {
  repository: string;
  commit: string;
  stage?: string;
  visit?: number;
  at?: string;
  /** Changed paths the log recorded (at most 50). */
  paths: string[];
  /** All changed paths of the commit; larger than `paths.length` when the log cut the list. */
  pathCount: number;
}

/**
 * An open gate with everything a person needs to answer it: the question, the permitted answers,
 * the task's request, the accepted outputs of the gate's stage, the task's commits, and whether
 * the task has an evidence sheet (shown in a frame, served by `/api/task/<id>/sheet`).
 */
export interface InboxGateView extends GateView {
  /** The task's request, in full. */
  request: string;
  /** Latest accepted outputs of the gate's stage, as stored; null while the stage has none. */
  outputs: { visit: number; outputs: unknown } | null;
  /** Every commit of the task, oldest first. */
  commits: CommitView[];
  /** `sheet: true` when the task has an approved proof plan; otherwise why it has no sheet. */
  evidence: { sheet: true } | { sheet: false; reason: string };
}

/** A gate that was answered: what the answer was and who gave it. */
export interface AnsweredGateView {
  factory: FactoryRefView;
  id: string;
  taskId: string;
  /** First line of the task's request. */
  taskTitle: string;
  stage: string;
  gate: string;
  question: string;
  answers?: string[];
  expectedOutputs: string;
  openedAt: string;
  answeredAt?: string;
  /** The answer chosen, when the gate restricted the answers. */
  choice?: string;
  /** The exact words of the answer. */
  text?: string;
  by?: string;
  channel?: string;
  /** Whether the answer was typed in an interactive terminal; absent when the log does not say. */
  interactive?: boolean;
}

export interface InboxResponse {
  now: string;
  /** Open gates of every factory, oldest first. */
  open: InboxGateView[];
  /** One page of answered gates, most recently answered first. */
  answered: AnsweredGateView[];
  /** Answered gates in all factories. */
  answeredTotal: number;
  /** Offset of the next page of answered gates; absent at the end. */
  answeredNext?: number;
}

/** Just the number of open gates, for the navigation. */
export interface InboxCountResponse {
  now: string;
  open: number;
}

export interface TaskRowView {
  factory: FactoryRefView;
  id: string;
  /** First line of the request. */
  title: string;
  status: TaskStatus;
  stage?: string;
  createdAt: string;
  /** When the task entered its current status (from the log). */
  statusSince?: string;
  cost: CostView;
  /** Visits of each stage above one, summed. */
  rework: number;
}

export interface TasksResponse {
  now: string;
  tasks: TaskRowView[];
  factories: FactoryRefView[];
  /** Every stage name seen in the listed tasks. */
  stages: string[];
}

export interface RepositoryView {
  repository: string;
  branch: string;
  path: string;
  present: boolean;
  baseCommit: string;
  headCommit?: string;
}

export interface TaskDetailView extends TaskRowView {
  request: string;
  failureReason?: string;
  position: { scopes: string[]; phase: string; stage?: string };
  workspace: string;
  repositories: RepositoryView[];
  /** From creation to now, or to the final status. */
  durationMs: number;
  visits: Record<string, number>;
  openGates: GateView[];
  eventCount: number;
}

export interface TaskResponse {
  now: string;
  task: TaskDetailView;
}

/**
 * A text kept by digest, as the list payload carries it: never the text itself. `preview` is at
 * most 160 characters of its start, on one line. Fetch the whole text from the text route.
 */
export interface TextRefView {
  sha256: string;
  size: number;
  /** True when the text is in a blob file (else it is inline in the stored event). */
  blob: boolean;
  preview: string;
  /** Marks the object as a reduced `TextRef`. */
  $text: true;
}

/**
 * An event as stored, with every `TextRef` in it replaced by a `TextRefView`. Events of types
 * this version does not know, or of a newer `schemaVersion`, come through the same way.
 */
export interface EventView {
  schemaVersion?: unknown;
  id: string;
  seq: number;
  time?: string;
  taskId?: string;
  runId?: string;
  stage?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  type: string;
  payload?: unknown;
}

export interface EventsPageResponse {
  events: EventView[];
  /** Pass as `after` for the next page. */
  next: number;
  /** True when this page reached the end of the log as it was. */
  done: boolean;
  total: number;
}

/** A new event in some factory's log, as the live stream announces it. */
export interface LiveAppend {
  factoryId: string;
  seq: number;
  taskId: string;
  type: string;
}
