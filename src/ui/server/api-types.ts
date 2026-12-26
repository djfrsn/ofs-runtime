/**
 * The JSON the control room's server sends and its page reads. Types only: the server imports
 * them with `import type`, the page compiles them away. Times are ISO 8601 strings; `now` in
 * every response is the server's clock, which the page uses for ages (so a test clock works).
 */

import type { BranchChoiceView } from "../../exec/branch-choice-types.js";
import type { ChangeKind } from "../../exec/events/improvement.js";
import type { ChangeState } from "../../improve/change-state.js";
import type { TaskAuthor, TaskState } from "../../measure/task-state-types.js";
import type { TaskStates } from "../../exec/states-types.js";
import type { AgentTime } from "../../model/agent-time.js";
import type { ScorerCost, ScorerFacts } from "../../measure/scorer-facts.js";
import type { BenchRunStatus } from "../../exec/events/benchmark.js";
import type { BenchVerdict } from "../../measure/verdict-types.js";
import type { HighRisk, WorkerTurns } from "../../numbers/index.js";
import type { StageIcon, StageTint } from "../../app/stage-looks.js";
import type { WorkerIconName } from "../../app/worker-icons.js";
import type {
  LooksFinishedView,
  NearMatchDetail,
  NearMatchView,
} from "./api/near-match-types.js";
import type { TaskDoingView } from "./api/doing-types.js";
import type { WithPull } from "./api/named-pulls-types.js";
import type { ListedCounts } from "./api/overview-counts-types.js";
import type { TaskRounds } from "./api/rounds-types.js";
import type { StepInDetail, StepInRow } from "./api/step-ins-types.js";
import type { TaskTold } from "./api/told-types.js";

export type TaskStatus =
  | "queued"
  | "running"
  | "waiting_gate"
  /** Goes on by itself at `retryDueAt`: its command is run again, or its agent's usage limit resets. */
  | "waiting_retry"
  | "completed"
  | "failed"
  | "cancelled";

export interface FactoryRefView {
  id: string;
  name: string;
}

/**
 * Cost the agents reported, and the cost the runtime estimated for turns that reported none
 * (docs/events.md). `usd: null` means no turn reported one; `estimatedUsd` is never part of `usd`,
 * so a reader always knows which kind of figure it has. `notReported` counts the turns with
 * neither, which are never read as zero.
 */
export interface CostView {
  usd: number | null;
  reported: number;
  estimatedUsd: number | null;
  estimated: number;
  notReported: number;
  inputTokens: number | null;
  outputTokens: number | null;
}

/**
 * Who caused an event, as its `actor` field records them (docs/events.md, "Who caused an event").
 * Absent wherever the log was written before that was recorded.
 */
export interface ActorView {
  kind: "person" | "delegate" | "agent" | "runtime";
  name: string;
  via: "cli" | "mcp" | "control-room" | "poll" | "runtime";
}

/** Who is looking at a gate and what they are doing (`ofs gate note`, docs/cli.md). */
export interface GateNoteView {
  /** `human` for a person, `delegate` for a delegate of one. */
  by: string;
  delegate?: string;
  text: string;
  /** When the note was written. */
  at: string;
  /**
   * True when it is older than the machine's limit; computed when the server read it, never
   * stored. A gate nobody touches sends no event, so a view that shows gates reads them again
   * every minute (`GATE_REFRESH`) and this answer is never older than that.
   */
  stale: boolean;
  /** Who wrote it. */
  actor?: ActorView;
}

/**
 * How a task was started: by an automation (docs/execution.md), with its name and what it was
 * started for, or by somebody's `ofs run`, `start_task` or click: `by` says whose, a person's or an
 * agent's, and is absent for a log written before that was recorded.
 */
export type TaskStartView =
  | { kind: "manual"; by?: { kind: string; name: string; via: string } }
  | {
      kind: "trigger";
      automation: string;
      /** The key of the item; with `cause`, when its schedule was due or it was asked for. */
      key: string;
      /** Absent for a poll's item. `asked`: `by` asked for it now. */
      cause?: "schedule" | "asked";
      /** The loop the automation said it was (`self-improvement`, `qa`); absent for none. */
      loop?: string;
      by?: { kind: string; name: string; via: string };
    };

/** What a task is called: its name, or without one the first line of its request, and its ticket. */
export interface TaskCalledView {
  ticket?: string;
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  /** The first line of the request. */
  title: string;
}

export interface GateView extends WithPull {
  factory: FactoryRefView;
  id: string;
  taskId: string;
  /** The ticket key of the gate's task, beside its id; absent when it carries none. */
  ticket?: string;
  /** The friendly name of the gate's task (`ofs run --name`); absent when it carries none. */
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  /** How the gate's task was started; absent where the reader did not look it up. */
  startedBy?: TaskStartView;
  /** First line of the task's request. */
  taskTitle: string;
  stage: string;
  gate: string;
  question: string;
  presented: string;
  expectedOutputs: string;
  answers?: string[];
  mode: "requested" | "completion" | "limit";
  openedAt: string;
  /** The exact `ofs answer` commands (one per allowed answer, or one with free text). */
  answerCommands: string[];
  /** The note that stands on the gate; absent when nobody noted it. The page cannot write one. */
  note?: GateNoteView;
}

export interface FailedTaskView extends WithPull {
  factory: FactoryRefView;
  id: string;
  /** The ticket key of the task, beside its id; absent when it carries none. */
  ticket?: string;
  /** The friendly name of the task (`ofs run --name`); absent when it carries none. */
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  title: string;
  failureReason?: string;
  /** When the task entered `failed`. */
  since?: string;
  /** The stage the task last started, which is where it failed; absent when it started none. */
  stage?: string;
  /** How the task was started; absent when its log does not say that it was created. */
  startedBy?: TaskStartView;
  /**
   * What a person recorded when they finished this task by hand (`ofs resolve`, 335). The task
   * is still failed, and waits on nobody; absent for one nobody resolved.
   */
  resolved?: TaskResolvedView;
}

/** An unfinished task that waits for a person, and for more than the answer to an open gate. */
export interface HeldTaskView extends WithPull {
  factory: FactoryRefView;
  id: string;
  ticket?: string;
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  title: string;
  /** What holds it, as `TaskHoldView` names it. */
  kind: string;
  /** What happened and what a person runs. */
  message: string;
  /** When the event that holds it was written. */
  since?: string;
  /** The stage the task last started; absent when it started none. */
  stage?: string;
  /** How the task was started; absent when its log does not say that it was created. */
  startedBy?: TaskStartView;
}

export interface FactoryCardView {
  id: string;
  name: string;
  repositories: string[];
  /**
   * The branch a task starts from when none is named: the one the factory declares, else the
   * default branch of its repositories. Absent when they do not say one, and without a repository.
   */
  defaultBranch?: string;
  /** By status alone: a held task is under its status, a failed one that a person landed too. */
  counts: Record<TaskStatus, number>;
  /** The same tasks as the Tasks page lists them; absent from an older server. */
  listed?: ListedCounts;
  openGates: number;
  cost: { today: CostView; week: CostView };
  /**
   * Tasks that ended in the last 7 calendar days, today included, and that the Tasks page lists as
   * complete: completed, or failed or cancelled and then landed by a person.
   */
  completedWeek?: number;
  /**
   * What stops this machine from running the factory: 0 when nothing does. Absent when that is not
   * known, as while the factory's files do not validate.
   */
  thingsToFix?: number;
  /** Errors in the factory's own files: 0 when they validate. Absent when they cannot be read. */
  fileErrors?: number;
  /** When the task that was created last was created; absent when the factory has no task. */
  lastTaskAt?: string;
  /** Registered, but no task was ever created in it (it has no state store yet). */
  fresh?: boolean;
}

export interface FactoryProblemView {
  id: string;
  name: string;
  kind: "missing" | "schema" | "identity" | "error";
  message: string;
}

export interface MachineView {
  slotsUsed: number;
  limit: number;
  /** An `ofs start` process holds the lock and its heartbeat is fresh. */
  runtimeAlive: boolean;
  /** How many steps the runners that hand over still run; absent while none does. */
  handingOver?: number;
}

export interface OverviewResponse {
  now: string;
  machine: MachineView;
  /** Open gates of every factory, oldest first. */
  gates: GateView[];
  /** Failed tasks of every factory, most recent failure first. */
  failed: FailedTaskView[];
  /** Held tasks of every factory, the latest first. A gate that is among `gates` is not repeated. */
  held?: HeldTaskView[];
  /**
   * The failed and cancelled tasks of every factory whose near match waits for an answer. A failed
   * one is among `failed` too. Absent from a server of a version that does not say.
   */
  looksFinished?: LooksFinishedView[];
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

/** A commit of a task, with its address on its forge once the log says it was pushed there. */
export interface TaskCommitView extends CommitView {
  url?: string;
  /**
   * One line that says what it is: the first statement of the summary its visit was accepted with,
   * else the commit's subject. Absent where the log holds neither.
   */
  title?: string;
  /**
   * Lines added and removed against the commit before it, a binary file counting none. Null: not
   * known, for a commit made before the log recorded it. The server always says one of the two.
   */
  size?: { added: number; removed: number } | null;
}

/** What `GET /api/task/<id>/commits` says: every commit the runtime made for the task, oldest first. */
export interface TaskCommitsResponse {
  commits: TaskCommitView[];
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
export interface AnsweredGateView extends WithPull {
  factory: FactoryRefView;
  id: string;
  taskId: string;
  /** The ticket key of the gate's task, beside its id; absent when it carries none. */
  ticket?: string;
  /** The friendly name of the gate's task (`ofs run --name`); absent when it carries none. */
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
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
  /** The kind of answerer: `human` for a person, `delegate` for a delegate of one. */
  by?: string;
  channel?: string;
  /** Whether the answer was typed in an interactive terminal; absent when the log does not say. */
  interactive?: boolean;
  /** The delegate that answered, when `by` is `delegate` (docs/cli.md). */
  delegate?: string;
  /** Who answered, in words: `foreman-bot (delegate)`, or the plain `by` for a person. */
  answerer?: string;
  /** Who answered, with their name and the way in. */
  actor?: ActorView;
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

/**
 * Something that keeps a task where it is until a person acts, read from its log
 * (`TaskSummary.holds` of the runtime's API).
 */
export interface TaskHoldView {
  /**
   * `gate-reopened`: a gate's row held an answer the log does not (decision 254), or its answer
   * cancelled the task, which was then retried (1020).
   * `no-agent`: nobody attends the task, and no agent is named that may do its next turn.
   * `paused`: somebody paused or stopped it (`ofs pause`, `ofs stop <task>`).
   */
  kind: string;
  /** What happened and what a person runs. */
  message: string;
  /** When it began to hold the task. */
  since: string;
  gateId?: string;
  /** Of `paused`: who paused it, how, and the note. */
  pause?: TaskPauseView;
}

export interface TaskPauseView {
  how: "pause" | "stop";
  /** The step that ran when it was paused has not ended yet. */
  pausing?: true;
  /** `human` or `delegate`. */
  by: string;
  delegate?: string;
  actor?: ActorView;
  note?: string;
}

/** The step a runner has in hand for the task: what a stop now would cut. */
export interface RunningStepView {
  /** Its phase: `turn`, `checks`, `command`, and so on. */
  step: string;
  stage?: string;
  /** It is a command that has begun and that is not run again by itself. */
  commandLost?: true;
}

export interface TaskRowView extends StepInRow, WithPull {
  factory: FactoryRefView;
  id: string;
  /**
   * The ticket key of the task (`ofs run --ticket`): the slice of the plan it is. The list shows
   * it beside the id and its filter matches it; absent when the task carries none. The task's own
   * page carries it too (`TaskDetailView` extends this).
   */
  ticket?: string;
  /** The friendly name of the task (`ofs run --name`); absent when it carries none. */
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  /** First line of the request. */
  title: string;
  status: TaskStatus;
  stage?: string;
  createdAt: string;
  /** When the task entered its current status (from the log). */
  statusSince?: string;
  /** `waiting_retry`: when it goes on. */
  retryDueAt?: string;
  /** `waiting_retry`: what for: its command's words ("landing: in the merge queue"), or the limit. */
  waiting?: string;
  /** Time of the task's terminal event; absent while it has not finished. */
  finishedAt?: string;
  cost: CostView;
  /** Visits of each stage above one, summed. */
  rework: number;
  /** Absent when nothing holds the task. */
  holds?: TaskHoldView[];
  /** SHA-256 of the factory the task runs under, from its log (decision 256). */
  factoryDigest?: string;
  /**
   * What a person recorded when they finished this failed or cancelled task by hand
   * (`ofs resolve`, 335). The status is unchanged; absent for a task nobody resolved.
   */
  resolved?: TaskResolvedView;
  /** How the task was started; absent when its log does not say that it was created. */
  startedBy?: TaskStartView;
  /** Why a failed task failed, as its record says; absent for any other, and where none is recorded. */
  failureReason?: string;
  /** What the last run of its application's guarantees found; absent for a task without any. */
  guarantees?: GuaranteeCountsView;
  /** At an open gate that opens only when its worker asks for a decision; absent for any other. */
  blocked?: true;
  /** How far it is in the states of its factory, and its marks; absent without either. */
  states?: TaskStates;
  /** What happens in it at this moment, or ended it; absent where the runtime records nothing of it. */
  doing?: TaskDoingView;
}

/** How many guarantees one run found kept and broken, and how many it could not judge. */
export interface GuaranteeCountsView {
  kept: number;
  broken: number;
  error: number;
}

/** A task a person finished by hand, as the log records it (`ofs resolve`, 335). */
export interface TaskResolvedView {
  /** Full commit id of the work; absent when the person named none. */
  commit?: string;
  /** The repository the commit was found in, as the task's log names it. */
  repo?: string;
  note: string;
  by: string;
  /** The delegate that resolved it, and the person it acted for. */
  delegate?: string;
  for?: string;
  at: string;
  /** Who resolved it. */
  actor?: ActorView;
}

export interface TasksResponse {
  now: string;
  tasks: TaskRowView[];
  factories: FactoryRefView[];
  /** Every stage name seen in the listed tasks. */
  stages: string[];
  /** An `ofs start` process holds the lock: a task shown as `running` really has one running it. */
  runtimeAlive: boolean;
  /** The definitions the list shows under its numbers, worded by `src/numbers`. */
  definitions: { rework: string };
}

export interface RepositoryView {
  repository: string;
  branch: string;
  path: string;
  present: boolean;
  baseCommit: string;
  headCommit?: string;
}

/**
 * A turn the runtime asked for and whose answer the log does not hold yet: a `turn.started` with
 * no `turn.completed` after it for the same session key, on a task that is still `running`.
 */
export interface TurnInProgressView {
  /** `stage`, `edge`, `gate` or `judge`. */
  kind: string;
  sessionKey: string;
  attempt: number;
  visit?: number;
  stage?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  startedAt: string;
  /** False when no `ofs start` is alive and no `ofs run` holds the task: nothing runs the turn now. */
  runtimeAlive: boolean;
}

/** One check of a stage visit, with the result that stood in the end. */
export interface VisitCheckView {
  name: string;
  /** The result of its last run in the visit. */
  passed: boolean;
  runs: number;
  /** An earlier run of the same check in the same visit did not pass. */
  failedBefore: boolean;
}

/**
 * One attempt of a stage visit: a turn the stage's worker was asked for, and how it ended
 * (docs/ui.md, "The page of a task"). `outcome` is absent while it runs, and for one the log
 * says no end of.
 */
export interface VisitAttemptView {
  attempt: number;
  startedAt: string;
  /** The last event of it: its turn's end, a check, the verdict on its output. */
  endedAt?: string;
  outcome?: "accepted" | "check-failed" | "rejected" | "cut";
  /** For `rejected` and `check-failed`: the reason `output.rejected` gives. */
  reason?: string;
  /** For `check-failed`: the first check of the attempt that did not pass. */
  check?: {
    name: string;
    command: string;
    exitCode: number | null;
    timedOut: boolean;
    /** Its `check.ran`: what it printed is the text `payload.output` of that event. */
    event?: string;
  };
  /** For `cut`: the limit that cut the turn, and the last thing the agent sent. */
  cut?: { limit: string; limitSeconds: number; lastActivity?: string };
  /** For `accepted`: the output `summary` of the stage, when it has one that is a text. */
  summary?: string;
}

/** One worker of a visit: one conversation in which the stage's own turns were asked. */
export interface VisitWorkerView {
  name: string;
  /** Which of the visit's workers of that name it is, from 2; absent for the first. */
  again?: number;
  /** The key of its conversation, without the task's prefix. */
  session: string;
  adapter?: string;
  model?: string;
  /** Its turns that completed. */
  turns: number;
  /** Those that began, also one that runs, was cut or failed; absent while the log has none. */
  turnsBegun?: number;
}

/** One visit of one stage, shown above the timeline (docs/ui.md, "Task"). */
export interface StageVisitView {
  stage: string;
  visit: number;
  /** The `stage.started` event: `#/task/<id>/e-<eventId>` scrolls the timeline to this visit. */
  eventId?: string;
  startedAt: string;
  endedAt?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  /** For a review stage: the reviewer the review policy chose for this visit. */
  reviewer?: {
    adapter: string;
    model: string;
    role?: string;
    independence?: string;
    escalated?: boolean;
  };
  /** Set when the review policy skipped the review for this visit (low risk). */
  reviewSkipped?: string;
  checks: VisitCheckView[];
  /** Cost of the stage's own turns of this visit (an edge, gate or judge turn is not one). */
  cost: CostView;
  /** The stage's own turns that completed. */
  turns: number;
  /** Those that began, also one that runs, was cut or failed; absent while the log has none. */
  turnsBegun?: number;
  /**
   * Who worked in it, in the order they began: the place in this list, from 1, names a worker's
   * conversation (`visit/<n>/conversation?worker=`). Absent before the first of its own turns.
   */
  workers?: VisitWorkerView[];
  /** The attempts of the visit, in their order; absent when the log has none for it. */
  attempts?: VisitAttemptView[];
}

/**
 * One step of `x-ofs.finally` of the task's last end that did not succeed
 * (docs/execution.md): a failed cleanup is reported where the task is read, not only in the log.
 */
export interface FinallyProblemView {
  name: string;
  /** The end it followed: `completed`, `failed` or `cancelled`. */
  end: string;
  /**
   * `fail`, `timeout`, `not-started`, `started` for a step the process died in, or `not-run` for
   * one that was not run because the factory's files changed before it started.
   */
  result: string;
  exitCode?: number | null;
  /** What went wrong and where its output is. */
  reason?: string;
}

/**
 * The pull request the runtime delivered for a task (docs/delivery.md), read from its log. The
 * task header shows it as a link; there is no view of its own.
 */
export interface TaskDeliveryView {
  url: string;
  number: number;
  base: string;
  head: string;
  draft: boolean;
  /** Whether the last delivery opened the pull request or updated it. */
  action: string;
  /**
   * The pull requests of the stack it is in, bottom to top (the last one is this task's);
   * absent when it is in no stack (docs/delivery.md).
   */
  stack?: string[];
}

/**
 * Where a task's factory was read from, as its `task.created` records it (docs/execution.md,
 * 414): the working tree of the registered folder, or the commit a branch named.
 */
export interface FactorySourceView {
  source: "worktree" | "branch";
  /** `branch`: the branch the machine config named. */
  branch?: string;
  /** The commit read (`branch`) or checked out (`worktree`); absent outside a git repository. */
  commit?: string;
  /** `branch`: why the fetch failed; the commit already there was used. */
  fetchFailed?: string;
  /** `worktree`: the branch checked out; absent on a detached HEAD. */
  checkedOut?: string;
  upstream?: string;
  /** `worktree`: commits behind the upstream, as last fetched. */
  behind?: number;
  /** `worktree`: whether the factory's folder had uncommitted changes. */
  dirty?: boolean;
}

/** One recorded decision of a task (`x-ofs.decisions`); open while `changedBy` is absent. */
export interface DecisionView {
  id: string;
  unclear: string;
  chosen: string;
  alternative: string;
  where?: string;
  /** The earlier decision this one replaces, and the later one that replaced this. */
  changes?: string;
  changedBy?: string;
  stage: string;
  visit: number;
  at?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  /** The gates whose answer named this decision in its text. */
  namedIn?: string[];
}

/**
 * Criteria the factory proposed for a task that was started without any (docs/review.md): the
 * list, who proposed it, the gate that approves it, and whether it still waits there.
 */
export interface CriteriaProposalView {
  criteria: Array<{ id: string; text: string }>;
  /** Who proposed, in words: `role foreman (claude-code/sonnet)`. */
  by: string;
  role?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  at?: string;
  gate?: string;
  approve?: string[];
  /** Why the list is empty: the worker returned no list the task can take. */
  problem?: string;
  waiting: boolean;
}

/** One check of a task's change after it was merged (`ofs qa`, docs/review.md). */
export interface QaCheckView {
  /** Which check of the task it is, from 1. */
  cycle: number;
  result: "accepted" | "returned" | "not-checked";
  /** What was looked at. */
  commit?: string | undefined;
  note?: string | undefined;
  findings: QaFindingView[];
  /** Groups the checks one QA run made on several tasks. */
  run?: string | undefined;
  /** Set on a correction, which stands in the place of what it corrects. */
  replaces?: number | undefined;
  /** The task that was started for what was found. */
  fix?: string | undefined;
  by: string;
  delegate?: string;
  channel: string;
  actor?: ActorView;
  at: string;
}

/** A problem a check found. Without `severity` and `category` it is not sorted yet. */
interface QaFindingView {
  severity?: string | undefined;
  category?: string | undefined;
  what: string;
  shown?: string | undefined;
  file?: string | undefined;
  line?: number | undefined;
  /** What the reviewer had said of it. Absent: that was not compared, and nothing is claimed. */
  review?: "blocked" | "noted" | "silent" | undefined;
  /** How it is known that this task caused it; absent reads as `said`. */
  cause?: "first-red" | "reproduced" | "said" | undefined;
  before?: string | undefined;
}

/**
 * The branch a task starts from, the one it lands in, and what an agent chose when it was asked to.
 * Either branch is absent when nothing recorded says which it is.
 */
export interface TaskBranchesView {
  from?: string;
  landsIn?: string;
  /** `pending` while no agent has chosen yet. */
  choice?: BranchChoiceView;
}

/** A task on its page. Its fields stand by name: a new one goes in its place, not at the end. */
export interface TaskDetailView
  extends TaskRowView,
    StepInDetail,
    NearMatchDetail,
    TaskRounds,
    TaskTold {
  /** What a stop of the task would cut now; absent while no runner has a step of it. */
  cuts?: RunningStepView;
  /** How long the task's agent turns took together, judge turns included. */
  agentTime: AgentTime;
  /**
   * The gates of the task that were answered, in the order they were opened, each with its
   * answer and who gave it. Absent from a server of a version that does not say.
   */
  answeredGates?: AnsweredGateView[];
  /** The branches it began from and lands in; absent when nothing recorded says either. */
  branches?: TaskBranchesView;
  /** Who created the task. */
  createdBy?: ActorView;
  /** The landed task that caused what this one is to mend, with its commit; absent without one. */
  causedBy?: { task: string; commit?: string };
  /** The latest criteria the factory proposed for the task; absent when it proposed none. */
  criteriaProposal?: CriteriaProposalView;
  /** What was found in its change after the merge, by check; absent for a task nobody checked. */
  qa?: QaCheckView[];
  /** The task's recorded decisions, oldest first; absent while it has recorded none. */
  decisions?: DecisionView[] | undefined;
  /** The pull request the task delivered; absent until it has one. */
  delivery?: TaskDeliveryView;
  /** The newest version of each document attached to the task, oldest name first. */
  documents: TaskDocumentView[];
  /** What a command stage listed and could not attach, and why; absent when there is nothing. */
  documentsLeftOut?: DocumentLeftOutView[] | undefined;
  /**
   * When the log first shows a runner at work on the task since it was started, or since it was
   * retried last: its run that holds now counts from there. Absent while it shows none.
   */
  runSince?: string;
  /** Wall time from `task.created` to the terminal event (to now while it has not finished), waiting included. */
  durationMs: number;
  /**
   * The reasoning level the task asked for, per role (`ofs run --effort`): the level its
   * workers of that role run at in place of the configured one. Absent for a task that asked
   * for none (docs/cli.md).
   */
  effort?: Record<string, string>;
  eventCount: number;
  /** Where the task's factory was read from; absent for a task created before it was recorded. */
  factorySource?: FactorySourceView;
  /** The digest of the factory's files as they are now, when the unfinished task runs on others. */
  factoryNow?: string;
  failureReason?: string;
  /** Steps of `x-ofs.finally` that did not succeed (empty when every one did, or there are none). */
  finallyProblems: FinallyProblemView[];
  /** The last run's findings and how many runs there were; absent for a task without any. */
  findings?: TaskFindingsView;
  /** The commit that may hold this failed task's work; absent when none waits for an answer. */
  nearMatch?: NearMatchView | undefined;
  /**
   * That the last delivery had nothing to deliver: the base, its commit that holds the work, and
   * when. Absent for a task that delivered a pull request.
   */
  nothingDelivered?: { base: string; commit: string; at: string };
  /**
   * The task this one was started on top of (`ofs run --onto`) and that task's branch; absent
   * for a task that stands on its own.
   */
  onto?: { task: string; branch: string };
  openGates: GateView[];
  position: { scopes: string[]; phase: string; stage?: string };
  repositories: RepositoryView[];
  request: string;
  /** An `ofs start` process holds the lock: a task shown as `running` really has one running it. */
  runtimeAlive: boolean;
  /** One row per stage visit, in the order the task made them. */
  stageVisits: StageVisitView[];
  /** How the task was started; absent when its log does not say that it was created. */
  startedBy?: TaskStartView;
  /** Absent unless a turn is in flight (the task runs and its latest turn has no answer yet). */
  turnInProgress?: TurnInProgressView;
  visits: Record<string, number>;
  workspace: string;
}

/** What the last command that declares `findings: true` printed (docs/guarantees.md). */
export interface TaskFindingsView {
  runs: number;
  at: string;
  stage?: string;
  visit: number;
  kind: "check" | "command";
  /** `check <name>` or `stage <name>`. */
  name: string;
  /** The commit `before` was measured at. */
  base?: string | undefined;
  findings: FindingView[];
  /** Why nothing was run. */
  errors: string[];
  /** Why the output could not be read; `findings` is then empty. */
  unreadable?: string;
}

/** One guarantee of the application as that run found it. */
export interface FindingView {
  id: string;
  kind: string;
  status: "kept" | "broken" | "error";
  says: string;
  /** Null, with the reason beside it, when there is none; absent when no base was given. */
  before?: number | null | undefined;
  beforeReason?: string | undefined;
  measured: number | null;
  limit?: number | undefined;
  /** On a ratchet, instead of `limit`. */
  pin?: number | null | undefined;
  /** Of the four numbers above. */
  unit: string;
  message: string;
  command: string;
  seconds: number;
}

/**
 * One document attached to a task: the newest version of that name. Its text is not here; the
 * page reads it from `/api/task/<id>/document/<name>`, served as its own document.
 */
export interface TaskDocumentView {
  name: string;
  title: string;
  /** `html`, `markdown` or `text`. */
  kind: string;
  size: number;
  version: number;
  /** Who attached it: the person who started the task, or one visit of one stage. */
  by: { kind: "person" } | { kind: "stage"; stage: string; visit: number };
  at: string;
  /** Who gave it with the task; absent for a stage's document. */
  actor?: ActorView;
}

/** A file one visit of a command stage listed as a document and could not attach. */
interface DocumentLeftOutView {
  stage: string;
  visit: number;
  /** The path as the stage lists it. */
  path: string;
  reason: string;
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
  /**
   * The reasoning level the agent reported for a turn's session and who decided it (`selected`
   * or `default`), on the events a turn writes when it returns; absent: not reported (docs/events.md).
   */
  reasoning?: { level: string; source: string };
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

// ---------------------------------------------------------------------------
// The Blueprint (`#/factory/<id>`)
// ---------------------------------------------------------------------------

/** A validation diagnostic, as the load layer reports it. Paths are factory-relative, never absolute. */
export interface DiagnosticView {
  code: string;
  severity: "error" | "warning";
  message: string;
  file?: string;
  pointer?: string;
}

/** One outgoing transition of a stage, or one entry edge of a scope. */
export interface MapEdgeView {
  /** A sibling stage name, or `end` (leaving the scope). */
  to: string;
  /** The condition the scope's worker decides on; absent on an unconditional edge. */
  when?: string;
  /**
   * The edge the runtime takes when no condition held: it has no `x-ofs.when`, and another edge of
   * its list has one.
   */
  fallback?: true;
}

/** A way the runtime itself may take from a stage, beside the stage's `to`. */
export interface MapOtherRouteView {
  /**
   * `limit`: a person accepts the work at the stage's visit limit (`x-ofs.atVisitLimit`).
   * `rework`: its delivery sends the work back (`x-ofs.deliver.rework`). `replan`: an answer at
   * its gate changed the acceptance criteria, so the proof plan is made again.
   */
  by: "limit" | "rework" | "replan";
  /** A sibling stage name, or `end`. */
  to: string;
  /** When it is taken, in words. */
  when: string;
}

/** A gate of a stage, and how it opens. */
export interface MapGateView {
  name: string;
  /**
   * `always`: unconditional. `when`: the scope's worker decides. `openIf`: a command decides.
   * `requested`: only when the stage's agent asks for it.
   */
  opens: "always" | "when" | "openIf" | "requested";
  /** The condition, for `opens: when`. */
  when?: string;
  /** The command, for `opens: openIf`. */
  openIf?: string;
  prompt: string;
  outputs: string;
  /** The permitted answers (`x-ofs.answers`), when the gate restricts them. */
  answers?: string[];
  /** The answer decides where the task goes from its stage (`map-routes.ts`). */
  picksRoute?: true;
  /** `x-ofs.ui.icon`, when the factory names one the control room has. */
  icon?: StageIcon;
  /** `x-ofs.ui.tint`, when the factory names one the control room has. */
  tint?: StageTint;
}

export interface MapCheckView {
  name: string;
  run: string;
  timeoutSeconds: number;
}

/** One model the review policy may pick as the reviewer. */
export interface MapReviewerCandidateView {
  adapter: string;
  model: string;
  reasoningLevel?: string;
  /** The model family (provider) independence is measured against. */
  family: string;
}

/**
 * Who reviews a review stage: not one model, but the candidates the review policy picks from for
 * each task. It chooses the most independent of the author's model — another family first, then
 * another model of the same family, then the same model in a new session — and equally
 * independent ones take turns (docs/review.md).
 */
export interface MapReviewerPlanView {
  /** The role the review worker declares, which the machine config maps. */
  role?: string;
  /** The candidates in the order the machine config lists them. */
  candidates: MapReviewerCandidateView[];
  /** The candidates at high risk, when the mapping names escalation models. */
  escalation?: MapReviewerCandidateView[];
  /** High risk, but no entry names an escalation model: the standard models review. */
  escalationMissing?: boolean;
  /** No role mapping on this machine: the review worker's own harness is the only candidate. */
  unmapped?: boolean;
}

/** One stage of the blueprint, as the map draws and explains it. */
export interface MapStageView {
  name: string;
  displayName?: string;
  description?: string;
  /** The scope that holds the stage: `root`, or the name of the scope stage. */
  scope: string;
  kind: "leaf" | "scope";
  /** Effective worker id. */
  worker: string;
  /** The adapter and model the worker runs on this machine, after the machine's role mapping. */
  adapter: string;
  model: string;
  reasoningLevel?: string;
  /** `inline`: the stage's worker drives its scope too. `child`: the scope's worker opens a child run. */
  session: "inline" | "child";
  /** `x-ofs.session`: one conversation per task and worker, or a fresh one for each visit. */
  conversation: "worker" | "fresh";
  maxVisits: number;
  maxAttempts: number;
  gates: MapGateView[];
  checks: MapCheckView[];
  to: MapEdgeView[];
  /** The ways a task can leave the stage by that `to` does not name; absent without one. */
  otherRoutes?: MapOtherRouteView[];
  /** The resolved prompt. Empty for a scope stage. */
  prompt: string;
  inputs?: string;
  outputs?: string;
  /** `x-ofs.outputSchema`, as stored. */
  outputSchema?: unknown;
  /** `x-ofs.review`: the stage is a review (docs/review.md). */
  review?: { author?: string; maxDiffBytes: number };
  /** Set for a review stage: the reviewer is chosen per task from these, not fixed to `model`. */
  reviewers?: MapReviewerPlanView;
  /** `x-ofs.proofPlan`: the stage returns a proof plan a person approves at `gate`. */
  proofPlan?: { gate: string; approve: string[] };
  /** `x-ofs.evidence: collect`. */
  collectsEvidence?: boolean;
  /** The resolved shared component this stage came from (`extends`). */
  importedFrom?: string;
  /** `x-ofs.ui.icon`, when the factory names one the control room has. */
  icon?: StageIcon;
  /** `x-ofs.ui.tint`, when the factory names one the control room has. */
  tint?: StageTint;
  /** `x-ofs.group`: the name of the group the stage is drawn in. */
  group?: string;
}

export interface MapScopeView {
  /** `root` for the blueprint's own scope, else the name of the stage that holds it. */
  name: string;
  /** The worker that drives the scope: it chooses the edges and decides the conditional gates. */
  worker: string;
  /** Entry edges, in order. */
  start: MapEdgeView[];
  /** Stage names of this scope, in declaration order. */
  stages: string[];
  /** Nesting depth: 0 for the root scope. */
  depth: number;
}

export interface MapBlueprintView {
  /** The root scope first, then each nested scope in declaration order. */
  scopes: MapScopeView[];
  /** Every stage of every scope, in declaration order. */
  stages: MapStageView[];
}

export interface MapWorkerIconView {
  /** An icon of the control room; the robot where the worker has a `picture`. */
  name: WorkerIconName;
  /** Where it is from: the worker's file, its role, or neither. */
  from: "file" | "role" | "none";
  /**
   * The name of the worker's own picture in its folder, drawn in place of the icon;
   * `/api/factory/<id>/worker-icon?worker=<worker id>` sends it.
   */
  picture?: string;
  /** Why the icon the file names is not drawn; `name` is then the robot. */
  problem?: string;
}

export interface MapWorkerView {
  id: string;
  /** The icon it has wherever the control room draws it (docs/architecture.md, "Worker icons"). */
  icon: MapWorkerIconView;
  /** False for a shared worker staffed straight from the blueprint (no `workers/<id>/` folder). */
  local: boolean;
  /** `foreman`, `custom`, or another declared role. */
  role: string;
  description?: string;
  /** The role the worker declares with `x-role`, which this machine maps to an adapter and a model. */
  declaredRole?: string;
  /** False when the worker declares a role this machine does not map: its harness is the factory's. */
  roleMapped?: boolean;
  adapter: string;
  model: string;
  reasoningLevel?: string;
  /** The resolved shared worker it extends, e.g. `warp/core/triage@1.0.0`. */
  sharedBase?: string;
  /** Stages it runs, and the scopes it drives (as `scope <name>`), in blueprint order. */
  runs: string[];
  /**
   * Set when the worker runs a review stage: `adapter` and `model` are then only the first entry
   * of its role mapping, and the review policy chooses from these for each task.
   */
  reviewers?: MapReviewerPlanView;
}

/** One rule of the permission policy an agent of this factory runs under (docs/harness.md). */
export interface MapPermissionRuleView {
  action: "allow" | "deny";
  /** Where the rule comes from: the runtime's own policy, the machine config, or the factory. */
  from: "runtime" | "machine" | "factory";
  /** ACP tool kinds the rule is about; absent means any kind. */
  kinds?: string[];
  /** Where the request's paths are, relative to the task workspace; absent means anywhere. */
  location?: "inside" | "outside";
  /** Regular expressions searched in the command line. */
  commands?: string[];
  /** Regular expressions searched in the tool name. */
  tools?: string[];
  /** Regular expressions searched in the request's paths. */
  paths?: string[];
  /**
   * Folders, by name (`$OFS_HOME`, `~/.ofs`), never as a path of this machine: the rule matches a
   * path inside one of them that is not inside the workspace.
   */
  under?: string[];
  reason?: string;
}

/**
 * The permission policy every agent of this factory runs under: the runtime's own policy, with the
 * machine config's override and then the factory's `x-ofs.permissions` applied. There is no
 * per-stage override, so one policy answers for every stage.
 */
export interface MapPermissionsView {
  /** What applies when no rule matches. */
  default: "allow" | "deny";
  /** In order. A matching `deny` rule wins over any matching `allow` rule. */
  rules: MapPermissionRuleView[];
  /** The machine config's override dropped the rules before it (`mode: replace`). */
  machineReplaced: boolean;
  /** The factory's override dropped the rules before it (`mode: replace`). */
  factoryReplaced: boolean;
}

/** A shared component the factory resolved through `extends`. */
export interface MapComponentView {
  kind: "blueprint" | "worker";
  /** As authored, e.g. `warp/core/triage@^1`. */
  ref: string;
  version: string;
  /** Where it came from, without any machine-local path. */
  source: string;
}

/** Whether this machine can run the factory, and what is missing when it cannot. */
export interface MapReadinessView {
  canRun: boolean;
  /** Roles the factory's workers declare that the machine config does not map. */
  unmappedRoles: Array<{ role: string; workers: string[] }>;
  /** Harness types with no adapter on this machine. */
  missingAdapters: Array<{ adapter: string; workers: string[] }>;
  /**
   * Declared repositories a task could not get a worktree of, with the command that maps one.
   * `unmapped`: no checkout on this machine. `gone`: one is mapped but its folder is not there.
   */
  missingCheckouts: Array<{
    repository: string;
    reason: "unmapped" | "gone";
    command: string;
  }>;
  /** Set when `factory.yaml` names the factory something else than the registry does. */
  renamed?: { registeredAs: string; nowNamed: string };
  /** Anything else that stops a run, in the words of the diagnostic. */
  other: string[];
}

export interface FactoryMapResponse {
  now: string;
  factory: {
    id: string;
    name: string;
    description?: string;
    repositories: string[];
    /** As `FactoryCardView` has it. */
    defaultBranch?: string;
  };
  /** Every registered factory, for the picker. */
  factories: FactoryRefView[];
  /** Absent when the factory does not load or does not validate: the diagnostics say why. */
  blueprint?: MapBlueprintView;
  workers: MapWorkerView[];
  components: MapComponentView[];
  /** The policy every agent of this factory answers tool requests under. */
  permissions: MapPermissionsView;
  /** Sorted; the factory is valid when none has severity `error`. */
  diagnostics: DiagnosticView[];
  readiness: MapReadinessView;
}

/** One task of the factory and the stage it sits at now. */
export interface MapTaskPositionView extends TaskCalledView {
  id: string;
  status: TaskStatus;
  stage: string;
  /** When the task entered its current status. */
  since?: string;
}

/** One past entry into a stage. */
export interface MapVisitView extends TaskCalledView {
  taskId: string;
  status: TaskStatus;
  visit: number;
  at: string;
}

export interface FactoryLiveResponse {
  now: string;
  /**
   * Per stage name: tasks there now, entries into it over the whole log, and how many tasks
   * entered it (a task that came back counts once).
   */
  stages: Record<string, { here: number; entries: number; tasks?: number }>;
  /** Every unfinished task of the factory that has reached a stage, newest status first. */
  positions: MapTaskPositionView[];
  /** Recent entries into the stage named by `?stage=`, newest first; empty without it. */
  visits: MapVisitView[];
}

// ---------------------------------------------------------------------------
// The numbers (`#/numbers`)
// ---------------------------------------------------------------------------

/** Which finishing times count. */
export type RangeKindView = "today" | "7d" | "30d" | "90d" | "all";
/** What the numbers of a range may be split by. */
export type SplitKindView = "none" | "worker" | "model" | "adapter";

/**
 * One number and the tasks behind it, computed by `src/numbers/report.ts`. `value` is null when
 * the log reported none, which the page shows as "not reported", never as 0. `tasks` are the task
 * ids the number counted; the page links to the task list filtered to them.
 */
export interface MeasureView {
  value: number | null;
  tasks: string[];
}

/** A count of human interventions and its mean over the tasks in the range. */
export interface InterventionView {
  count: MeasureView;
  mean: number | null;
}

/** A number about one named thing: a stage, a check or a class of refused request. */
export interface NamedMeasureView extends MeasureView {
  name: string;
}

/**
 * Refused requests of one class, with up to three of them as they were asked (each cut at 300
 * characters) and why they were refused, the most frequent reason first. `reasons` is empty when
 * no event of them recorded one, and absent from an older server.
 */
export interface DenialMeasureView extends NamedMeasureView {
  examples: string[];
  reasons?: { reason: string; count: number }[] | undefined;
}

/** The numbers over one set of tasks: the whole range, or one group of a split. */
export interface NumbersGroupView {
  /** `''` for every task in the range; otherwise the worker, model or adapter (or `not recorded`). */
  key: string;
  tasks: number;
  completed: MeasureView;
  failed: MeasureView;
  /** How many of the failed tasks a person has marked as resolved (`ofs resolve`). */
  failedResolved: MeasureView;
  cancelled: MeasureView;
  cost: {
    sum: MeasureView;
    median: MeasureView;
    /** What the runtime estimated for turns that reported no cost; never part of `sum`. */
    estimated: MeasureView;
    /** Agent turns with an estimated cost. */
    turnsEstimated: MeasureView;
    tasksNotReported: MeasureView;
    turnsNotReported: MeasureView;
  };
  interventions: {
    gateAnswers: InterventionView;
    gateAnswersPerson: InterventionView;
    gateAnswersNonInteractive: InterventionView;
    kickbacks: InterventionView;
    retries: InterventionView;
    cancels: InterventionView;
  };
  /** Done autonomously: `share.value` is a fraction of 1 over the `of` tasks that ended. */
  clean: { share: MeasureView; of: number };
  /** Milliseconds from `task.created` to the completing event. */
  timeToCompletion: { median: MeasureView; p90: MeasureView };
  rework: {
    stages: NamedMeasureView[];
    rejectedOutputs: MeasureView;
    failedChecks: NamedMeasureView[];
  };
  /**
   * Acts that only exist when something went wrong. This and the next three are absent from an
   * older server.
   */
  hands?: InterventionView;
  /** `hands` by what each was, most first; a kind there was none of is absent. */
  handKinds?: NamedMeasureView[];
  /** Messages, answers that sent the work back, and cancels: never part of `hands`. */
  changesOfMind?: InterventionView;
  mindKinds?: NamedMeasureView[];
  /** Notes written about the tasks (`ofs note`): never part of `hands`. */
  notes?: InterventionView;
  /**
   * Tasks that ended for each interrupt (`mean`, null when there was none), and the interrupts by
   * kind: tasks that `failed`, and tasks that completed with a hand (`assisted`).
   */
  workBetweenInterrupts?: {
    mean: MeasureView;
    failed: MeasureView;
    assisted: MeasureView;
  };
}

/** The numbers of the tasks that ended on one UTC day, each as defined for the range. */
export interface NumbersDayView {
  /** The day, `2026-03-01`. */
  day: string;
  /** Tasks that ended on it. */
  tasks: number;
  completed: number;
  failed: number;
  cancelled: number;
  /** Tasks with at least one hand, however they ended. */
  withHand: number;
  /** Hands on them. This and `cleanWeek` are absent from an older server. */
  hands?: number;
  changesOfMind: number;
  /** The share done autonomously, a fraction of 1; null when no task ended on the day. */
  clean: number | null;
  /** The same over this day and the six before it, those before the range included. */
  cleanWeek?: number | null;
  /** Null when the day had no interrupt. */
  workBetweenInterrupts: number | null;
}

export interface NumbersResponse {
  now: string;
  /**
   * The range asked for, and the window it worked out to. `all` has no start of its own (it
   * counts everything), so it carries `allTime: true` and the page says "all time" with the dates
   * of the first and the last task that finished instead of the epoch.
   */
  range: {
    kind: RangeKindView;
    label: string;
    from: string;
    to: string;
    allTime?: boolean;
  };
  /**
   * The same numbers over the period before the range: as many whole calendar days, ending where
   * the range starts. Absent for `all`, which has nothing before it, and from a server that does
   * not say it. It is of every task of that period together, whatever the split.
   */
  previous?: {
    from: string;
    to: string;
    /** Tasks that finished in it. */
    tasks: number;
    total: NumbersGroupView;
    denials: DenialMeasureView[];
    /** Its days, as `days` below. Absent from an older server. */
    days?: NumbersDayView[];
  };
  /** The first and last finishing times in this scope, whatever the range; absent when nothing has finished. */
  finished?: { first: string; last: string };
  /**
   * The next wider range that has a task in it, for a range that has none. Absent when the range
   * has tasks, or when no wider range has any either.
   */
  wider?: { kind: RangeKindView; label: string; tasks: number };
  split: SplitKindView;
  /** Every registered factory, readable or not, for the scope control. */
  factories: FactoryRefView[];
  /** The factory the numbers are of; absent when they are of all of them together. */
  factory?: string;
  /** Set when that factory's state cannot be read: there are no numbers, and this says why. */
  unreadable?: { kind: FactoryProblemView["kind"]; message: string };
  /** Tasks that finished in the range and the scope. */
  tasks: number;
  /** Tasks that have finished in the scope, whatever the range (an empty range says so). */
  finishedEver: number;
  total: NumbersGroupView;
  /** One per split value, most tasks first; empty when the split is `none`. */
  groups: NumbersGroupView[];
  /**
   * What each worker's own turns in the range were and cost, most tasks first. Only with the split
   * `worker`, whose groups say another thing: whole tasks, by the worker of the last stage turn.
   */
  workerTurns?: WorkerTurns[];
  /** Permission denials by the class of the request, most first. */
  denials: DenialMeasureView[];
  /**
   * The reviews at high risk with a verdict in the range, as `ofs reviews` counts them: also those
   * of a task that has not finished. Only with `?factory=`; absent from an older server.
   */
  highRisk?: HighRisk;
  /**
   * One point for each UTC day the range touches, oldest first, over every task in the range
   * whatever the split; all time starts on the day the first task ended. Absent from an older
   * server.
   */
  days?: NumbersDayView[];
  /** One line per number, exactly as `src/numbers/report.ts` computes it. */
  definitions: Record<string, string>;
  /**
   * The workers the tasks of the scope ran on, by name, whatever the range and the filter: what
   * `?worker=` can be. A task's worker is that of its last stage turn, as for the split.
   */
  workers?: string[];
  /** The worker the numbers are narrowed to (`?worker=`); absent when they are of every worker. */
  worker?: string;
  /**
   * The automations that started tasks of the scope, by name, whatever the range and the filters:
   * what `?automation=` can be. Absent from an older server.
   */
  automations?: string[];
  /** The automation whose tasks alone the numbers are of (`?automation=`), when one was asked for. */
  automation?: string;
}

// ---------------------------------------------------------------------------
// Measure (`#/measure`)
// ---------------------------------------------------------------------------

/** One verdict of a scorer's judge, from the task's log. Every text is shown as text. */
export interface ScoreVerdictView extends Partial<TaskCalledView> {
  taskId: string;
  /** `worker <id>`, `stage <name>` or `task`. */
  target: string;
  label: string;
  passed: boolean;
  /** The judge's own words. */
  reason: string;
  at: string;
  /**
   * The judge's model against the one that did the work: `different-family` (another company's),
   * `different-model` (the same company's) or `same-model-new-session`. Absent in an older score.
   */
  independence?: string;
  /** Whether the judge was given the change and the code, and why not. Absent in an older score. */
  code?: { given: boolean; reason?: string };
}

/** Seven days of a scorer's verdicts. */
export interface ScorerWeekView {
  /** When the seven days begin: a midnight of this machine. */
  from: string;
  verdicts: number;
  /** Absent, as the rate is, for a scorer whose grades are hidden. */
  passed?: number;
  /** `passed / verdicts`; null in a week without a verdict, which is not a rate of zero. */
  passRate?: number | null;
  /** How many tasks the verdicts are of: one task scored twice counts once. */
  tasks?: number;
}

/** Seven days of a factory's scoring, over every scorer. */
export interface ScoredWeekView {
  /** When the seven days begin: a midnight of this machine. */
  from: string;
  /** The tasks that got a verdict of any scorer; a task scored in two weeks counts in each. */
  tasks: number;
}

/** What a scorer's own file says about how it scores, read for `?factory=`. */
export interface ScorerConfigView {
  description?: string;
  /** The share of tasks it scores by itself, in percent (0 to 100). */
  samplingRate: number;
  /** What it scores: each listed worker, each listed stage, or the task as a whole. */
  target: { kind: "workers" | "stages" | "task"; names: string[] };
  /** The model of its judge; absent when neither the scorer nor the factory's defaults name one. */
  model?: string;
  /** A label passes when its score is at least this. */
  passingScore: number;
  labels: Array<{ value: string; score: number; description?: string }>;
  /** The digest of the rubric and labels as the file has them now. */
  rubricDigest: string;
  /** What an agreement record must reach for the scorer to be validated. */
  minSamples: number;
  minAgreement: number;
  /** The scorer's file, by its name in the factory's folder. */
  file?: string;
  /** The Markdown body of the file: the rubric as its judge reads it. */
  rubric?: string;
}

/** The grades of a validated scorer: those its agreement record covers, no other. */
export interface ScorerGradesView {
  verdicts: number;
  passed: number;
  /** `passed / verdicts`; null without a verdict. */
  passRate: number | null;
  /** The most recent verdicts, newest first, at most ten. */
  last: ScoreVerdictView[];
}

/**
 * One scorer of one factory: whether it is validated and why, its counts and its cost. A scorer
 * that is not validated has no `grades`: the server leaves out what its judge said.
 */
export interface ScorerRowView extends ScorerFacts {
  factory: FactoryRefView;
  /** There only when it is validated. */
  grades?: ScorerGradesView;
  /** The last twelve weeks, oldest first, the last one ending with today. */
  weekly?: ScorerWeekView[];
  /** From the scorer's file; only for the factory `?factory=` names, when its files can be read. */
  config?: ScorerConfigView;
}

/** One trial of one configuration on one task, as a cell of the run's table shows it. */
export interface BenchTrialView {
  /** 1-based. */
  trial: number;
  /** `pass`, `fail`, `judge-only`, `needs_human`, `error`, `not-run`, or whatever the file says. */
  outcome: string;
  /** False when nothing was measured (filtered, a setup error, a configuration that refused). */
  ran: boolean;
  /** Why the outcome is what it is, when the run recorded a reason. */
  reason?: string;
  /** The agent run only; null when the run recorded none. */
  durationMs: number | null;
  /** Null when the adapter reported no cost: the page shows "not reported", never zero. */
  costUsd: number | null;
  /**
   * Whether the judge graded the trial, or why it did not run; never what it said, because this
   * judge is not validated.
   */
  judge?: string;
  /** True when a check of the trial ran into its time limit; absent otherwise. */
  timedOut?: boolean;
  /** True when the agent was stopped at the time limit of a trial; absent otherwise. */
  outOfTime?: true;
}

/** One cell of the configuration-by-task table: every trial of that pair, in order. */
export interface BenchCellView {
  configuration: string;
  task: string;
  trials: BenchTrialView[];
}

/** One configuration of a run, as the report summarises it. */
export interface BenchConfigurationView {
  name: string;
  /** What the configuration overrode, in the report's own words. */
  overrides: string;
  trials: number;
  ran: number;
  pass: number;
  fail: number;
  /** `pass / (pass + fail)`; null when no code check decided a trial of it. */
  codePassRate: number | null;
  /** Set when no trial of this configuration ran: why. */
  notRunReason?: string;
  /** Summed over the trials that reported one; null when none did. */
  costUsd: number | null;
  /** Trials that reported a cost, of the ones that ran. */
  costReported: number;
  meanDurationMs: number | null;
}

/** One point of the cost-against-pass-rate chart. */
export interface BenchChartPointView {
  configuration: string;
  costUsd: number;
  passRate: number;
  ran: number;
}

/** A benchmark run as the list shows it. */
export interface BenchRunRowView {
  factory: FactoryRefView;
  runId: string;
  suite: string;
  /** The suite's folder name, to tell a run of one suite from a run of another. */
  suiteSlug?: string;
  startedAt?: string;
  configurations: number;
  tasks: number;
  trials: number;
  /** How a queued run stands; absent for a run of a version that queued none. */
  state?: BenchRunStatus;
  /** Why a queued run ended as it did, when its log says. */
  reason?: string;
  /** Set when the run's report file cannot be read: the run is listed, with the reason. */
  problem?: string;
  endedAt?: string;
  /** Summed over the configurations that reported one; null when none did. Absent with `problem`. */
  costUsd?: number | null;
}

/** A benchmark suite as the factory's files declare it, read for `?factory=`. */
/** One override of a suite's configuration: the worker, and the harness or model it is given. */
export interface BenchSuitePartView {
  worker: string;
  harness?: string;
  model?: string;
}

export interface BenchSuiteView {
  slug: string;
  name: string;
  description?: string;
  /** What it measures, in the words a run's `target` uses. */
  target: string;
  judgeModel?: string;
  configurations: Array<{
    name: string;
    overrides: string;
    /** Each override apart: the worker, and the harness and the model it gets, where it names one. */
    parts?: BenchSuitePartView[];
  }>;
  tasks: Array<{
    slug: string;
    title: string;
    /** How many checks of its own decide a trial of it. */
    checks: number;
    /** The commit of each repository a trial of it starts from. */
    refs: Array<{ repository: string; commit: string }>;
    /** Who wrote the change it was made from; absent when its file does not say. */
    author?: TaskAuthor;
    /** How it stands on its five checks: a comparison takes it once it passed all. */
    state?: TaskState;
  }>;
  /** The command that runs it. */
  command: string;
}

/** The run the view shows: its configurations, its table and its chart. */
export interface BenchRunView {
  factory: FactoryRefView;
  runId: string;
  suite: { slug: string; name: string };
  target: string;
  startedAt?: string;
  endedAt?: string;
  trialsPerTask: number;
  judgeModel?: string;
  configurations: BenchConfigurationView[];
  tasks: Array<{ slug: string; title: string }>;
  /** One per configuration and task, configuration by configuration. */
  cells: BenchCellView[];
  /**
   * The judge's own work, kept apart from the configurations' cost, as `ofs bench` does.
   * `verdicts` counts the labels the judge gave; `costUsd` is summed over the judge turns whose
   * adapter reported a cost (`costReported` of them), which need not be the same trials.
   */
  judge: { verdicts: number; costUsd: number | null; costReported: number };
  chart: {
    points: BenchChartPointView[];
    /** Configurations not drawn, with the reason (a cost nobody reported is never a zero). */
    omitted: Array<{ configuration: string; reason: string }>;
  };
  /** The commit the factory was read from, and the branch whose head it was; of a queued run. */
  commit?: string;
  branch?: string;
  /** Who queued it, by their name in the log. */
  startedBy?: string;
  /** How long the agent of a trial may work. */
  limitSeconds?: number;
  /** What follows from the run, as its report has it. Absent in a report of an earlier version. */
  verdict?: BenchVerdict;
}

export interface MeasureResponse {
  now: string;
  /** Every registered factory, readable or not. */
  factories: FactoryRefView[];
  /** One row per scorer of every factory, by factory and then by slug. */
  scorers: ScorerRowView[];
  /** Every benchmark run of every factory, newest first. */
  runs: BenchRunRowView[];
  /** The run shown: the newest, or the one `?run=` asked for. Absent when there is none. */
  run?: BenchRunView;
  /** Set when the run asked for is unknown or its report file cannot be read. */
  runProblem?: { runId: string; message: string };
  /** The suites of the factory `?factory=` names, by slug. Absent when its files cannot be read. */
  suites?: BenchSuiteView[];
  /** The last twelve weeks of the factory `?factory=` names: the tasks that were scored in each. */
  tasksScored?: ScoredWeekView[];
}

// ---------------------------------------------------------------------------
// Improve (`#/improve`)
// ---------------------------------------------------------------------------

/** The largest member patterns of a roll-up, with their counts. */
export interface ImproveRollupMemberView {
  id: string;
  label: string;
  count: number;
}

/**
 * One pattern of the improve report: the signals that group together by kind, stage, worker and
 * detail, and whether it is a candidate for a proposal. `label` holds text from the log (a check
 * name, a reason class) and is shown as text.
 */
export interface ImprovePatternView {
  id: string;
  label: string;
  kind: string;
  stage?: string;
  worker?: string;
  /** Signals in the pattern. */
  signals: number;
  /** Different tasks among them. */
  tasks: number;
  taskIds: string[];
  candidate: boolean;
  /** Why it is a candidate: `threshold`, `task`, or `rollup`. */
  why?: string;
  /** Set on a roll-up: how many patterns it holds, and the largest of them. */
  rollup?: { members: number; top: ImproveRollupMemberView[] };
  /** Open proposals made on it, or on a pattern that shares its signals (a roll-up and its members). */
  openProposals: string[];
  /** The exact `ofs improve --pattern` command; set only on a candidate with no open proposal. */
  proposeCommand?: string;
  firstAt: string;
  lastAt: string;
}

/**
 * Where a proposal's change is: a branch in the factory's repository, or a patch file. Neither is
 * a path of the server's machine: `repository` is the name of the repository's folder (the last
 * part of its path), and `file` the name of the patch file in the folder of the proposal's record.
 */
export type ImproveWhereView =
  | {
      kind: "branch";
      repository: string;
      branch: string;
      base: string;
      commit?: string;
    }
  | { kind: "patch"; file: string }
  | { kind: "none" };

/** One proposal as the list shows it: a task, or a record of an older version. */
export interface ImproveProposalRowView {
  id: string;
  state: "open" | "merged" | "dismissed" | "refused" | ChangeState;
  pattern: { id: string; label: string };
  createdAt: string;
  where: ImproveWhereView;
  /** The cost the record or the proposing task states, or "not reported". */
  cost: string;
  /** The first line of the agent's summary, or its title (empty for a refused or unwritten one). */
  summary: string;
  /** What is behind it: the signals of its pattern, and the tasks they are of. */
  evidence?: { signals: number; tasks: number };
  /** On a proposal that is a task, and only there. */
  change?: {
    /** What it asks for; absent until the agent proposed something. */
    kind?: ChangeKind;
    /** The task that makes the change, once a person approved it. */
    task?: TaskCalledView & { id: string; status: string; stage?: string };
  };
}

/** What may be said of a scorer whose grades are hidden. */
export interface HiddenJudgeView {
  slug: string;
  reason: string;
  graded: number;
  labelled: number;
  needs: number;
  cost: ScorerCost;
}

export interface ImproveResponse {
  now: string;
  /** Every registered factory, readable or not, for the factory control. */
  factories: FactoryRefView[];
  /** The factory the report is of; its id is empty when no factory is registered. */
  factory: FactoryRefView;
  /** `x-ofs.improve`, in force for this factory. */
  settings: { minSignals: number; minTasks: number };
  /** The sentence that says when a pattern is a candidate. */
  candidateRule: string;
  /** Signals counted. */
  signals: number;
  /** Signals left out: used by a proposal that was answered, before `since`, of another task. */
  excluded: { used: number; beforeSince: number; otherTasks: number };
  /** Candidates first, then the other patterns, as `ofs improve --report` orders them. */
  patterns: ImprovePatternView[];
  /** The factory's proposals, newest first. */
  proposals: ImproveProposalRowView[];
  /** Scorers that take part and are not validated: their failing scores are not counted. */
  hiddenJudges?: HiddenJudgeView[];
  /** Why the factory's own files could not be read (the default thresholds then apply). */
  problem?: string;
  /** Why the signals of plugins were left out of the count, as a sentence without its stop. */
  pluginProblem?: string;
  /** Set when the factory's state cannot be read: there are no signals, and this says why. */
  unreadable?: { kind: FactoryProblemView["kind"]; message: string };
}

/** One change a proposal makes, in the agent's words. */
export interface ImproveChangeView {
  /** Factory-relative path. */
  file: string;
  why: string;
  prevents: string;
}

/** One signal behind a proposal: the event, and the task it is in. */
export interface ImproveEventRefView {
  eventId: string;
  taskId: string;
}

export interface ImproveProposalResponse {
  now: string;
  factory: FactoryRefView;
  proposal: ImproveProposalRowView;
  /** The agent's summary, in full. */
  summary: string;
  by: string;
  channel: string;
  interactive: boolean;
  /** The worker whose harness ran the session, and the bound on its turns. */
  session: { worker: string; adapter: string; model: string; maxTurns: number };
  changes: ImproveChangeView[];
  /** Changed files, factory-relative. */
  files: string[];
  /** The events behind the proposal's pattern, each with its task. */
  events: ImproveEventRefView[];
  /** The diff as text, when the record holds it. */
  diff?: string;
  /**
   * The command that prints the diff when the record does not hold it (the server never runs git
   * for it): `ofs improve diff <proposal>`, which works from any folder.
   */
  diffCommand?: string;
  /**
   * The command that compares the factory as it is with the proposed one on its benchmark
   * (`ofs improve compare <proposal>`, from any folder), or the note that there is nothing to
   * compare them on.
   */
  bench: { commands: string[]; note?: string };
  /**
   * The folder of the proposal's record, from the runtime's home (`$OFS_HOME`), with `/` between
   * its parts: where its patch file, its worktree and the reports of its benchmarks are.
   */
  recordFolder: string;
  /** `ofs improve dismiss <id>`, for an open proposal. */
  dismissCommand?: string;
  /** Why the runtime refused each turn (a refused proposal). */
  refusals: Array<{ turn: number; rule: string; message: string }>;
  dismissed?: { at: string; by: string; reason?: string };
}

/** A new event in some factory's log, as the live stream announces it. */
export interface LiveAppend {
  factoryId: string;
  seq: number;
  taskId: string;
  type: string;
}

/** A trigger's poll was recorded in some factory's poll log, as the live stream announces it. */
export interface LivePolls {
  factoryId: string;
}

/** The runner of a task recorded what its agent did in the turn that is running (`event: turn`). */
export interface LiveTurnChange {
  factoryId: string;
  taskId: string;
}

/** A theme the page can show: its own, or the person's file (`ofs ui --theme`). */
type ThemeChoiceId = "default" | "custom";

interface ThemeEntry {
  id: ThemeChoiceId;
  label: string;
}

/** `GET /api/themes`: the themes to offer, and the one to start with when nothing else is chosen. */
export interface ThemesResponse {
  themes: ThemeEntry[];
  default: ThemeChoiceId;
}

/** A task that changed lately, as the frame of the new control room lists it. */
export interface RecentTaskView {
  factory: FactoryRefView;
  id: string;
  /** The ticket key of the task; absent when it carries none. */
  ticket?: string;
  /** The friendly name of the task (`ofs run --name`); absent when it carries none. */
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  /** First line of the request. */
  title: string;
  status: TaskStatus;
  /** When the task's record last changed. */
  changedAt: string;
  /** As in the list of tasks: absent for a task no person landed. */
  finishedByHand?: StepInRow["finishedByHand"];
  /** It is `running` and nothing runs it now: its runner stopped, or somebody paused it. Absent for any other. */
  paused?: true;
  /**
   * It is under way and waits: for a person to merge its pull request, or to run a step again.
   * Absent for any other.
   */
  waits?: "person" | "step";
}

/** `GET /api/frame`: what the frame of the new control room shows of this machine. */
export interface FrameResponse {
  now: string;
  /** The version of the runtime that serves the page. */
  version: string;
  /**
   * The person of this machine, as their events name them: `OFS_ACTOR`, else `actor.name` of the
   * machine config, else the operating system's user name (docs/events.md).
   */
  actor: { name: string };
  /** The tasks of every factory that changed last, newest first; four at most. */
  recent: RecentTaskView[];
}

/** One registered factory, as its group in the sidebar needs it. */
export interface FrameFactoryView {
  id: string;
  /**
   * The branch the factory's files are read from: the one its `source` names, else the one
   * checked out in its folder. Absent outside a git repository and on a detached HEAD.
   */
  branch?: string;
  /** How many of the Blueprint's diagnostics are errors. */
  errors: number;
  /** `readiness.canRun` of the Blueprint. */
  canRun: boolean;
}

/** `GET /api/frame/factories`: every registered factory, readable or not, in the registry's order. */
export interface FrameFactoriesResponse {
  now: string;
  factories: FrameFactoryView[];
}

/** `GET /api/frame/proposals?factory=<id>`: how many proposals of a factory await an answer. */
export interface FrameProposalsResponse {
  now: string;
  open: number;
}
