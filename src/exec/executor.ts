import { randomUUID } from "node:crypto";
import type { FactorySourceRecord } from "./factory-source-types.js";
import { Ajv, type ValidateFunction } from "ajv";
import type {
  AgentDriver,
  Edge,
  EffectiveFactory,
  EffectiveWorker,
  Gate,
  Json,
  JsonObject,
  LeafStage,
  Stage,
  TurnKind,
  TurnRequest,
  TurnResult,
} from "../model/types.js";
import { turnCutOf, type TurnCut } from "../model/turn-cut.js";
import { turnLimits, type TurnLimits } from "../model/types.js";
import { assessOpening } from "../autonomy/gate.js";
import {
  documentEvents,
  documentsProblem,
  type DocumentCandidate,
} from "../documents/attach.js";
import { documentsForTurn } from "../documents/copies.js";
import { withDocuments } from "../documents/prompt.js";
import { collectStageDocuments } from "../documents/stage.js";
import { noteActor, type Actor } from "./actor.js";
import {
  assertMayRun,
  attendedHolds,
  isUnattended,
  NoAgentError,
  passedOverNews,
  recordHeld,
} from "./attended.js";
import { buildCommandEnv, type CommandEnvRule } from "./command-env.js";
import {
  commandCwd,
  commandEnv,
  exitCodeListed,
  exitCodeMapping,
  exitResult,
  makeOutputsFile,
  readOutputsFile,
  startedWithoutEnd,
  lastWords,
  visitStartedAt,
  waitingNote,
  type OutputsFile,
} from "./command-stage.js";
import { LiveTurnWriter } from "./live-turn.js";
import { AgentLimitError, LimitedDriver } from "./limited-driver.js";
import { beginWait, limitStep } from "./limit-steps.js";
import { isObject } from "../load/json.js";
import { storedCriteriaSection } from "./criteria.js";
import type * as Recording from "./decisions.js";
import { taskEffort, withTaskEffort, type TaskEffort } from "./effort.js";
import { commandTaskBase, withTaskBase } from "./task-base.js";
import {
  capped,
  deliveryHead,
  checksOf,
  inTheWayRepair,
  keptWords,
  lastLookDue,
  syncDue,
  syncRepair,
  syncRoute,
  TARGET_MOVED,
} from "./delivery-sync.js";
import {
  retryDecision,
  retryInterval,
  unchangedSince,
  waitingFor,
} from "./retry.js";
import {
  recordNotRun,
  runFinallySteps,
  runSetupSteps,
  type OtherFiles,
} from "./finally-run.js";
import {
  finallySteps,
  FINALLY_LOG_TYPES,
  pendingFinally,
  setupSteps,
  unrunSteps,
  type FinallyStep,
} from "./finally-steps.js";
import { stoppedFor, watchRun, workStopped } from "./cancel-watch.js";
import { runCommand, runShellCommand, type CommandResult } from "./commands.js";
import { checkDetails, findingsEvents, findingsLimit } from "./findings.js";
import {
  declaredWeight,
  type PausableLimits,
  runPooled,
  unitsEnv,
  type WorkAsk,
  type WorkGate,
} from "./work.js";
import {
  ConfigError,
  factoryDefaults,
  gateCondition,
  gateSettings,
  runSettings,
  stageSettings,
  type Defaults,
  type RunSpec,
  type StageSettings,
} from "./config.js";
import { stageDelivery } from "../deliver/deliver.js";
import type { DeliveryOutcome } from "../deliver/outcome.js";
import { passedBefore } from "./check-again.js";
import { postStageReview } from "../review/post-step.js";
import type { Identities } from "../identity/tokens.js";
import { deliveredOutputs } from "../deliver/outputs.js";
import { deliverPrompt } from "../deliver/prompt.js";
import { syncedTarget, taskOnto } from "../deliver/state.js";
import { syncTarget } from "../deliver/sync.js";
import { advanceToMerge } from "../deliver/sync-advance.js";
import { attemptSyncs, newestMerge } from "../deliver/sync-log.js";
import type { BeforePush } from "../deliver/fresh.js";
import type { TaskOnto } from "../deliver/stack-types.js";
import { factoryTracker } from "../deliver/tracker.js";
import { chooseByCondition, edgeFacts } from "./edge-output.js";
import {
  cancelledAt,
  declaredRework,
  GATE_WORDS_EVENTS,
  isBehind,
  onlyOnRequest,
  STAGE_START_EVENTS,
  wordsBefore,
  type GateWords,
} from "./edge-gate.js";
import { edgeCondition } from "./edge-when.js";
import {
  checkFactoryDigest,
  factoryDigest,
  factoryState,
  recordContinued,
} from "./factory-digest.js";
import { reopenUnverifiedGate } from "./gate-check.js";
import { edgeTargetMoved } from "./target-round.js";
import {
  ENTRY_EVENTS,
  enterStage,
  planEntry,
  type EntryAsk,
  type EntryPlan,
} from "./visit-entry.js";
import {
  atVisitLimit,
  reportedEnd,
  visitLimitAction,
  visitLimitGate,
  visitLimitReason,
  visitLimitWait,
} from "./visit-limit.js";
import type {
  DeliveryReturn,
  PendingLimitEdge,
  VisitLimitEdgePayload,
} from "./visit-limit-types.js";
import {
  approvalAnswer,
  checkpointsOf,
  reachedAt,
  runTargets,
  runToGate,
  type Checkpoint,
} from "./run-to-stop.js";
import {
  ITERATE,
  RUN_TO_EVENTS,
  RUN_TO_GATE,
  standingRunTo,
  type StandingRunTo,
} from "./run-to.js";
import { shellArgv } from "./shells.js";
import { taskBranchName, taskCreatedBranch } from "./task-branch.js";
import {
  isSimulatedCrash,
  LeaseLostError,
  LockHeldError,
  TaskBusyError,
  UnknownTaskError,
} from "./errors.js";
import {
  newEvent,
  type CommandOutcome,
  type EdgeChoice,
  type EdgeOption,
  type EventContext,
  type NewEvent,
  type OfsEvent,
  type PayloadMap,
  type RiskTier,
  type TaskCriterion,
  type TaskTrigger,
  type TextRef,
  type TurnCutPayload,
} from "./events.js";
import {
  complaintEvents,
  complaintsAsked,
  complaintsPrompt,
} from "./complaints.js";
import type { Complaint } from "./events/complaint.js";
import { BlueprintIndex } from "./graph.js";
import { rootRunId, visitSessionKey, workerSessionKey } from "./ids.js";
import { pendingMessages } from "./message-log.js";
import { TurnMessages } from "./message-steer.js";
import type { Frame, GateAnswer, Phase, Position } from "./position.js";
import {
  afterGatePrompt,
  edgePrompt,
  gateDecisionPrompt,
  messageTurnPrompt,
  replayContext,
  retryPrompt,
  stageProtocol,
  stagePrompt,
  withMessages,
  withWords,
} from "./prompts.js";
import { acceptReviewOutputs, ReviewPolicy } from "../review/policy.js";
import type { TakenOver } from "../review/assign.js";
import { TaskRoles, type MachineRoles } from "./task-roles.js";
import {
  parseEdgeReply,
  parseGateReply,
  parseStageReply,
  type StageReply,
} from "./protocol.js";
import {
  TERMINAL_STATUSES,
  type GateRecord,
  type NewTurn,
  type Store,
  type TaskRecord,
  type TurnRecord,
  type TaskStatus,
} from "./store.js";
import {
  DirectoryWorkspaces,
  headCommit,
  type PreparedWorkspace,
  type WorkspaceProvider,
  type WorkspaceRequest,
} from "./workspace.js";
import type { LockAsk, LockTimes } from "../registry/git-lock-types.js";
import { openScratch, readingGitEnv, withScratchNote } from "./scratch.js";
import { prepareWorkspace } from "./workspace-record.js";
import {
  guardAfter,
  guardBefore,
  stageUndoneReason,
  unlessUndone,
  type TurnGuardContext,
} from "./turn-guard.js";
import { reportedContext, sessionConfigured } from "./turn-cost.js";
import { toolTime } from "./turn-times.js";
import { landingStages, mergedOutside } from "./intervention-landing.js";
import {
  branchTip,
  inContext,
  tipLeft,
  withoutRepeats,
} from "./intervention-noticed.js";
import {
  checkStageOutputs,
  evidenceStartRefusal,
  planApproval,
  planGatePrompt,
  planRecorded,
  proofPrompt,
  refuseGateRequest,
  stageToPlanAgain,
  stageEvidence,
} from "../proof/hooks.js";
import {
  changeGate,
  checksMerged,
  proposesCriteria,
} from "../load/xofs-read-only.js";
import type * as ChangeHooks from "./improvement.js";
import type * as ProposalHooks from "./proposal.js";
import type * as CheckHooks from "./qa-stage.js";
import { workerRole } from "../review/roles.js";

const DEFAULT_LEASE_TTL_MS = 60_000;

/** Cut turns in a row allowed in one stage visit before the task fails (docs/execution.md). */
export const MAX_TURN_CUTS = 3;

export interface StepInfo {
  taskId: string;
  /** What the step did, e.g. `turn`, `check`, `edge`, `gate.opened`. */
  step: string;
  /** Number of steps this executor has committed so far (1-based). */
  count: number;
}

export interface ExecutorOptions {
  factory: EffectiveFactory;
  store: Store;
  driver: AgentDriver;
  /** Default: a plain folder per task under `$OFS_HOME/factories/<id>/workspaces/`. */
  workspaces?: WorkspaceProvider;
  /** A runner holds a task's lease for this long without a heartbeat. Default 60 s. */
  leaseTtlMs?: number | undefined;
  /**
   * How often a run reads whether another process cancelled its task or, during a turn, sent it a
   * message. Default 500 ms.
   */
  cancelPollMs?: number | undefined;
  /** How long a git command waits for a lock file, and when one is dead; tests use shorter times. */
  lockTimes?: Partial<LockTimes> | undefined;
  /**
   * How often at most the record of the turn a runner is running is written while the turn runs
   * (`live-turn.ts`). Default `LIVE_TURN_WRITE_MS`; 0 writes every change, which tests use.
   */
  liveTurnMs?: number | undefined;
  /** Runs a check's and an `openIf`'s command. Default: this machine's shell (`commands.ts`). */
  runCommand?: typeof runCommand;
  /** Called after each committed step. Tests throw `SimulatedCrash` here to kill the run. */
  onStep?: (info: StepInfo) => void;
  /**
   * An embedder's extra environment for a check and a gate's `openIf` command (never logged).
   * It does **not** reach a command stage (`x-ofs.run`): that one gets the cleaned environment
   * and the variables the runtime resolved for it, and nothing else (docs/config.md).
   */
  env?: NodeJS.ProcessEnv;
  /**
   * The machine's rule for the environment of every command the runtime runs for the factory
   * (a check, an `openIf` command, a proof command, a command stage): which of the runtime's own
   * variables reach them (`commands.env.pass`, docs/config.md). Default: the fixed list only.
   */
  commands?: CommandEnvRule;
  /**
   * The named GitHub identities of this machine (`identities`, docs/config.md): where the token
   * of the name a delivering stage carries (`x-ofs.deliver.as`) comes from. Default: none, so
   * every delivery runs `gh` with its own sign-in and a stage that names one fails its attempt.
   */
  identities?: Identities;
  /**
   * Complete the task as soon as this stage is done (after its checks and gates, before its
   * edges are followed). Used by benchmarks that target one stage. The result holds that stage's outputs.
   */
  stopAfterStage?: string;
  /** The review policy of review stages (`x-ofs.review`): the machine's role mappings. Default: no mappings. */
  review?: ReviewPolicy;
  /**
   * The workers and the review policy under the machine's roles as they are now, asked before each
   * step that can start a turn (docs/config.md). Default: `factory` and `review`, unchanged.
   */
  roles?: () => MachineRoles;
  /**
   * The machine's work pool (docs/design/work-pool.md): a check and a command stage's command
   * wait there for their units. Default: none, and every command starts at once.
   */
  work?: WorkGate | undefined;
  /** Digest of the factory's own files (decision 256). Default: `factoryDigest(factory)`. */
  factoryDigest?: string;
  /** Reads the factory's files again and returns their digest (decision 260). Default: none. */
  freshDigest?: () => Promise<string>;
  /** The machine's default adapter, which the judge of a gate's policy runs on (docs/autonomy.md). */
  defaultHarnessType?: string | undefined;
  /**
   * Why the committed change of a task that came from a proposal is one it may not make
   * (`src/improve/limits.ts`); undefined for a change it may, and for every other task.
   */
  changeLimits?: (
    events: readonly OfsEvent[],
    workspace: PreparedWorkspace,
  ) => Promise<string | undefined>;
}

/** How the process that runs a task ends the run from outside (`ofs stop`, docs/cli.md). */
export interface RunSignals {
  /** Aborted: the step that runs ends and is committed, and no other one starts. */
  stop?: AbortSignal | undefined;
  /** Aborted: the work in flight is stopped at once and its step is not committed. */
  quit?: AbortSignal | undefined;
  /** Called before each step: aborts the signals above for a request nobody has read yet. */
  look?: () => void;
  /** How long the task waited for its run slot, for its `slot.waited`; undefined: it did not. */
  slotWaitedMs?: number | undefined;
  /** Who started or resumed this run, for its `runner.started`. */
  actor?: Actor | undefined;
  /** Who asked for the stop, for the `runner.stopped` of a run the stop ended. */
  stoppedBy?: () => Actor | undefined;
}

export interface RunOutcome {
  taskId: string;
  status: TaskStatus;
  failureReason?: string;
  /** The phase whose work `RunSignals.quit` stopped, when it stopped some. */
  cut?: Phase["kind"];
  /** Set while no agent is named that may do the task's next turn: what a person adds (`attended.ts`). */
  held?: string;
  /** Open gates of the task (when `status` is `waiting_gate`). */
  openGates: GateRecord[];
}

/** One executor step: the events it produced and the position after it, committed together. */
interface Commit {
  step: string;
  position: Position;
  status?: TaskStatus;
  events: NewEvent[];
  turn?: NewTurn;
  /** Writes into the log of another task, in the transaction of the step: the record of a check. */
  also?: () => void;
}

interface RunState {
  task: TaskRecord;
  workspace: PreparedWorkspace;
  signal: AbortSignal;
  /** The runner of this run: the owner of the task's lease (`RunnerState.owner`). */
  runner: string;
  /** For the git commands made for the task: how they go on when they meet a lock file. */
  locks: LockAsk;
}

/** What ends the steps of a run. */
interface StepSignals {
  /** Aborted: the work in flight is stopped. */
  signal: AbortSignal;
  /** Asked before each step: whether no other one may start. */
  stopping: () => boolean;
}

/** Where a run is. */
interface RunAt {
  /** What an error of the run is logged with. */
  during: string;
  /** `RunOutcome.cut`. */
  cut?: Phase["kind"];
}

type EdgesPhase = Extract<Phase, { kind: "edges" }>;
type EnterPhase = Extract<Phase, { kind: "enter" }>;
type TurnPhase = Extract<Phase, { kind: "turn" }>;
type CommandPhase = Extract<Phase, { kind: "command" }>;
type ChecksPhase = Extract<Phase, { kind: "checks" }>;
type GatesPhase = Extract<Phase, { kind: "gates" }>;
type WaitPhase = Extract<Phase, { kind: "wait" }>;

function clone<T>(value: T): T {
  return structuredClone(value);
}

function top(pos: Position): Frame {
  const frame = pos.stack[pos.stack.length - 1];
  if (!frame) throw new Error("empty scope stack");
  return frame;
}

function withPhase(pos: Position, phase: Phase): Position {
  const next = clone(pos);
  next.phase = phase;
  return next;
}

/**
 * The `enter` phase an edge leads to. `again` at the visit-limit gate marks the entry as the one
 * more than `maxVisits` allows, so `enter` lets it through and `visit.counted` records it.
 */
function enterPhase(
  stage: string,
  atLimit: VisitLimitEdgePayload | undefined,
): Phase {
  const enter: Phase = { kind: "enter", stage };
  if (atLimit?.answer === "again") enter.atLimitGate = true;
  return enter;
}

/** The `number`th (1-based) of the edges listed after `from`. */
function edgeAt(edges: readonly Edge[], number: number, from: string): Edge {
  const edge = edges[number - 1];
  if (!edge) throw new Error(`edge ${number} of ${from} is not listed`);
  return edge;
}

/** Where an edge leads, and what `edge.chosen` says when that is not the stage it names. */
interface EdgeRoute {
  target: string;
  mark: Pick<EdgeChoice, "insteadOf">;
}

/** How an edge was chosen, the options it was chosen from, and the turn that chose it. */
interface EdgeDecision {
  choice: EdgeChoice;
  options: EdgeOption[];
  /** The events of the turn that chose (none when code chose). */
  turnEvents: NewEvent[];
  turn: NewTurn | undefined;
  /** The factory says the edge is taken only because the target moved (`x-ofs.targetMoved`). */
  moved: boolean;
  /**
   * Set when the edge is taken after the `visit-limit` gate was answered: the limit is not looked
   * at again, and `edge.chosen` says which answer let the edge be taken (docs/execution.md).
   */
  atLimit?: VisitLimitEdgePayload;
}

/** One turn the executor asks of an agent. */
interface TurnAsk {
  kind: TurnKind;
  worker: EffectiveWorker;
  sessionKey: string;
  prompt: string;
  /** The context of the turn's events. */
  context: EventContext;
  meta: {
    stage?: string | undefined;
    scope?: string;
    visit?: number;
    attempt?: number;
    gate?: string | undefined;
  };
  /** What cuts the turn: the stage's limits, or the factory's defaults (docs/harness.md). */
  limits: TurnLimits;
  /** A review stage's turn: it may not change files (docs/review.md). */
  review?: boolean;
  /** A delivering stage's turn: it may not change files either (docs/delivery.md). */
  deliver?: boolean;
  /** A read-only stage's turn (`x-ofs.readOnly`): it may not change files (docs/execution.md). */
  readOnly?: boolean;
  /** Written to the log with `turn.started`: what the runtime could not prepare for the turn. */
  notes?: NewEvent[];
}

const notesOf = (ask: TurnAsk): NewEvent[] => ask.notes ?? [];

/** A turn's result, its transcript row and events, and what the guard undid (docs/execution.md). */
interface AskedTurn {
  result: TurnResult;
  turn: NewTurn;
  events: NewEvent[];
  /** What the agent is told when the turn changed files it may not change; they were undone. */
  undone: string | undefined;
}

/** A result or a check a stage rejected: the next attempt is told why, or the task fails. */
interface Rejection {
  phase: {
    stage: string;
    visit: number;
    attempt: number;
    requested: string[];
  };
  stage: LeafStage;
  settings: StageSettings;
  reason: string;
  /** More text for the next attempt, such as a check's output. */
  details?: string | undefined;
  events: NewEvent[];
  turn?: NewTurn | undefined;
  /** A delivery only its target sends back: it moved, and conflicts with the work. */
  moved?: boolean;
  /** Why a delivery sends the work back, for a person; without it, `reason`. */
  sentBack?: DeliveryReturn;
}

/** What a stage visit has done when the runtime looks for a message before accepting its result. */
interface MessageLook extends Omit<Rejection, "reason" | "details"> {
  /** What else the agent has to know of its last turn. */
  note?: string | undefined;
}

/** The outputs a stage's visit ended with, accepted, and the events that led to them. */
interface AcceptedOutputs {
  stage: Stage;
  visit: number;
  attempt: number;
  outputs: Json;
  /** The gates requested and answered in the visit. */
  requested: string[];
  events: NewEvent[];
}

/** The last look before the push of a stage that syncs: the delivery's hook, and what it found. */
interface LastLook {
  hook?: BeforePush;
  /** The events of the looks that let the delivery go on. */
  events: NewEvent[];
  /** The step to commit instead of the delivery, when a look sent the work elsewhere. */
  held?: Commit;
}

/** What one run of a command stage ended as, and the outputs it leaves behind. */
interface CommandEnd {
  result: CommandOutcome;
  outputs: Json;
  /** Why the task fails; absent when the command ended successfully. */
  reason?: string;
}

/** What `commandEnd` needs to read one run of a command stage. */
interface CommandEndAsk {
  stage: LeafStage;
  spec: RunSpec;
  result: CommandResult;
  outputsFile: string;
  /** Where the command's output is kept, for the reason a person reads. */
  where: string;
}

/** What one run of a command stage was started with. */
interface CommandStart {
  /** The outputs file of this run, created empty (the previous run's is discarded with it). */
  file: OutputsFile;
  /** The variables the runtime resolved for the command. */
  env: Record<string, string>;
  /** Which run of this visit it is; absent for a stage that cannot ask to be run again. */
  run?: number | undefined;
  /** Clock value when it started. */
  began: number;
}

/** What `scheduleRetry` needs after a run of a command stage asked to be run again later. */
interface RetryCommit {
  taskId: string;
  stage: LeafStage;
  spec: RunSpec;
  exitCode: number | null;
  /** Clock value at the first start of the command in this visit. */
  startedAt: number;
  /** Runs the command has had in this visit, the one that just ended included. */
  runs: number;
  /** The events of this run, which the commit carries. */
  events: NewEvent[];
  ctx: EventContext;
  /** What the run said it waits for (`waitingNote`). */
  note: string | undefined;
}

/** A stage turn's reply that asks for a gate. */
type GateAsked = Extract<StageReply, { status: "needs_gate" }>;

/** A requested gate, opened (its event and the position that waits at it) or refused. */
type GateRequest =
  | { opened: PayloadMap["gate.opened"]; next: Position }
  | { refused: string };

/** This process's hold on a task while it runs it. */
interface RunnerState {
  owner: string;
  /** The runner whose lease this one took over. */
  takeover?: string;
  /** Whether `runner.started` is in the log. */
  started: boolean;
  /** Who started this run (`RunSignals.actor`). */
  actor: Actor | undefined;
  /** How long the task waited for its slot (`RunSignals.slotWaitedMs`). */
  slotWaitedMs: number | undefined;
  /** Who stopped it, when a stop was asked for (`RunSignals.stoppedBy`). */
  stoppedBy: () => Actor | undefined;
  /** The task's workspace, once it is prepared: where its branch is read when the run ends. */
  workspace?: PreparedWorkspace;
}

/** `T` with every key whose value may be undefined made optional and its undefined removed. */
type Defined<T> = {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
} & {
  [K in keyof T as undefined extends T[K] ? K : never]?: Exclude<
    T[K],
    undefined
  >;
};

/** Drops undefined values so payloads stay plain JSON. */
function defined<T extends object>(value: T): Defined<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as Defined<T>;
}

/**
 * The answers the factory's gates got in the latest visit of the stage `from`. The runtime's own
 * gate where a task stops (`run-to`) is no gate of the factory's graph: no edge is judged by it.
 */
function answersOf(frame: Frame, from: string | undefined): GateAnswer[] {
  if (from === undefined) return [];
  const visit = frame.results[from]?.visit;
  return Object.values(frame.gateAnswers).filter(
    (a) => a.stage === from && a.visit === visit && a.gate !== RUN_TO_GATE,
  );
}

/** A gate's answer, as the context of the scope run keeps it. */
function answerOf(gate: GateRecord, visit: number): GateAnswer {
  const answer: GateAnswer = {
    stage: gate.stage,
    visit,
    gate: gate.gate,
    answeredBy: gate.answeredBy ?? "unknown",
  };
  if (gate.delegate !== undefined) answer.delegate = gate.delegate;
  if (gate.choice !== undefined) answer.choice = gate.choice;
  if (gate.text !== undefined) answer.text = gate.text;
  return answer;
}

function checkFailure(
  run: CommandResult,
  changed: boolean,
  seconds: number,
): string {
  if (changed) return "changed the delivery candidate";
  if (run.timedOut) return `timed out after ${seconds}s`;
  return `exited with code ${run.exitCode ?? "none"}`;
}

/**
 * Walks a task through the blueprint. Every decision between stages is made in code, or by a
 * scope worker choosing from a list the code built. Each step's events and the new position are
 * appended to the factory's log in one transaction before the next step starts.
 */
export class Executor {
  readonly factory: EffectiveFactory;
  readonly store: Store;
  private readonly options: ExecutorOptions;
  private readonly driver: AgentDriver;
  private readonly workspaces: WorkspaceProvider;
  private readonly graph: BlueprintIndex;
  private readonly checkpoints: readonly Checkpoint[];
  /** What an answer may name with `--to`; every gate is opened with it. */
  private readonly targets: string[];
  private readonly leaseTtlMs: number;
  private readonly cancelPollMs: number | undefined;
  private readonly lockTimes: Partial<LockTimes> | undefined;
  private readonly liveTurnMs: number | undefined;
  private readonly onStep: ((info: StepInfo) => void) | undefined;
  private readonly env: NodeJS.ProcessEnv | undefined;
  private readonly commands: CommandEnvRule;
  private readonly work: WorkGate | undefined;
  private readonly identities: Identities | undefined;
  private readonly stopAfterStage: string | undefined;
  private readonly roles: TaskRoles;
  /** Digest of the factory this executor was built from (decision 256). */
  readonly digest: string;
  private readonly freshDigest: (() => Promise<string>) | undefined;
  private readonly runnerId = randomUUID();
  private readonly validators = new Map<string, ValidateFunction>();
  /** The schemas of a factory were held to the meta-schema when it was loaded (`checkJsonSchema`). */
  private readonly ajv = new Ajv({
    allErrors: true,
    strict: false,
    validateSchema: false,
    code: { optimize: false },
  });
  private runs = 0;
  private steps = 0;

  /** Whether a stage of the factory declares `x-ofs.decisions`, and `decisions.ts` when one does. */
  private declares?: boolean;
  private recording?: typeof Recording;

  constructor(options: ExecutorOptions) {
    this.options = options;
    this.factory = options.factory;
    this.store = options.store;
    this.driver = new LimitedDriver(options.driver, options.store);
    this.workspaces = options.workspaces ?? new DirectoryWorkspaces();
    this.graph = BlueprintIndex.of(options.factory);
    this.checkpoints = checkpointsOf(options.factory);
    this.targets = runTargets(this.checkpoints, this.graph.allStages());
    this.leaseTtlMs = options.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS;
    this.cancelPollMs = options.cancelPollMs;
    this.lockTimes = options.lockTimes;
    this.liveTurnMs = options.liveTurnMs;
    this.onStep = options.onStep;
    this.env = options.env;
    this.commands = options.commands ?? {};
    this.work = options.work;
    this.identities = options.identities;
    this.stopAfterStage = options.stopAfterStage;
    this.roles = new TaskRoles(
      {
        workers: options.factory.workers,
        review: options.review ?? new ReviewPolicy(),
      },
      options.roles,
      (taskId) => isUnattended(this.store, taskId),
    );
    this.digest = options.factoryDigest ?? factoryDigest(options.factory);
    this.freshDigest = options.freshDigest;
  }

  /**
   * What the executor asks of a stage that proposes a task's criteria (`proposal.ts`), loaded
   * before a run of a factory that has such a stage. Undefined in every other factory, which
   * loads nothing for it and runs as before.
   */
  private proposal: typeof ProposalHooks | undefined;
  /** The same for a stage that proposes an improvement (`improvement.ts`). */
  private change: typeof ChangeHooks | undefined;
  /** The same for a stage that checks merged changes (`qa-stage.ts`). */
  private check: typeof CheckHooks | undefined;

  private async loadProposal(): Promise<void> {
    const root = Object.values(this.factory.blueprint?.root.stages ?? {});
    if (this.proposal === undefined && root.some(proposesCriteria))
      this.proposal = await import("./proposal.js");
    if (this.change === undefined && root.some((s) => changeGate(s)))
      this.change = await import("./improvement.js");
    if (this.check === undefined && root.some(checksMerged))
      this.check = await import("./qa-stage.js");
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Creates a queued task. `entryStage` starts it at any stage, also one inside a nested scope.
   * `risk` declares a risk tier for review stages (docs/review.md). `documents` are attached to
   * it by the person who started it (docs/execution.md); a batch that breaks a rule throws.
   */
  createTask(
    request: string,
    options: {
      entryStage?: string;
      risk?: RiskTier;
      /** The ticket key of the task; checked against the pattern before this is called. */
      ticket?: string;
      /** The task's friendly name; checked against `task-name.ts` before this is called. */
      name?: string;
      /** Where that name came from; recorded beside it. */
      nameFrom?: PayloadMap["task.created"]["nameFrom"];
      /**
       * The reasoning level the task asks for, per role (`ofs run --effort`); checked against
       * the rules of `effort.ts` before this is called.
       */
      effort?: TaskEffort;
      /** The acceptance criteria given with the request (`criteria.ts`). */
      criteria?: readonly TaskCriterion[];
      /** The automation that started the task, and what for. */
      trigger?: TaskTrigger;
      /** The branch of a task for a claimed item (`claimedBranchName`); absent: the usual name. */
      branch?: string;
      /**
       * The task this one starts on top of, with that task's branch: checked and resolved from
       * the parent's own log before this is called (docs/delivery.md).
       */
      onto?: TaskOnto;
      /** The landed task that caused what this one mends; looked up before this is called. */
      causedBy?: PayloadMap["task.created"]["causedBy"];
      /** The commit the task's branch starts at (docs/review.md, a check after the merge). */
      startAt?: PayloadMap["task.created"]["startAt"];
      documents?: readonly DocumentCandidate[];
      /** Where the factory was read from (`src/registry/factory-source.ts`, 414). */
      factorySource?: FactorySourceRecord;
      /** The machine's harness and how it was chosen, as `task.created` records it. */
      harness?: PayloadMap["task.created"]["harness"];
      /** Who starts the task: on `task.created` and on the documents given with it. */
      actor?: Actor;
    } = {},
  ): TaskRecord {
    const root = this.graph.root;
    const documents = options.documents ?? [];
    const problem = documentsProblem(documents);
    if (problem !== undefined) throw new Error(problem);
    let phase: Phase = { kind: "edges", attempt: 1 };
    if (options.entryStage !== undefined) {
      if (!this.graph.hasStage(options.entryStage)) {
        throw new Error(
          `entry stage ${options.entryStage} is not a stage of the blueprint`,
        );
      }
      const [first, ...rest] = this.graph.pathTo(options.entryStage);
      if (first === undefined)
        throw new Error(`entry stage ${options.entryStage} has no path`);
      phase = { kind: "enter", stage: first, path: rest };
    }
    return this.store.transaction(() => {
      const taskId = this.store.newTaskId();
      const runId = rootRunId(taskId);
      const frame: Frame = {
        scope: root.name,
        worker: root.worker,
        runId,
        results: {},
        gateAnswers: {},
      };
      const position: Position = { stack: [frame], phase };
      const created: PayloadMap["task.created"] = {
        request,
        position,
        factoryDigest: this.digest,
        // The name of the task's branch is decided here, so a task created before this version
        // keeps `ofs/<task id>` however long after the change it is first run (404).
        branch: options.branch ?? taskBranchName(taskId, options.ticket),
        ...defined({ startAt: options.startAt }),
      };
      if (options.entryStage !== undefined)
        created.entryStage = options.entryStage;
      if (options.risk !== undefined) created.risk = options.risk;
      if (options.ticket !== undefined) created.ticket = options.ticket;
      if (options.name !== undefined) created.name = options.name;
      if (options.nameFrom !== undefined) created.nameFrom = options.nameFrom;
      if (options.effort !== undefined) created.effort = options.effort;
      if (options.criteria !== undefined && options.criteria.length > 0)
        created.criteria = [...options.criteria];
      if (options.trigger !== undefined)
        created.trigger = { ...options.trigger };
      if (options.onto !== undefined) created.onto = options.onto;
      if (options.causedBy !== undefined) created.causedBy = options.causedBy;
      if (options.factorySource !== undefined)
        created.factorySource = options.factorySource;
      if (options.harness !== undefined) created.harness = options.harness;
      noteActor(created, options.actor);
      this.store.append(
        taskId,
        [
          newEvent("task.created", created),
          ...documentEvents({
            store: this.store,
            candidates: documents,
            by: { kind: "person" },
            events: [],
            actor: options.actor,
          }),
          newEvent("scope.entered", { scope: root.name }),
        ],
        this.workerContext(runId, root.worker),
      );
      return this.taskRecord(taskId);
    });
  }

  /**
   * Runs the task until it completes, fails, or waits at a gate or for the next run of a command
   * stage. Call again to continue (after a gate answer, when the due time has come, or after a
   * crash: the task continues from its last committed step, and a turn that was in flight is
   * issued again).
   *
   * A task that already finished runs only the `x-ofs.finally` steps its end still owes (the
   * crash rule): the steps of an end are part of reaching that end.
   *
   * When the factory's files are not the ones the task runs under and only closing work is left,
   * that work runs under the task's own files, from the runtime's copy of them (`startedWith`).
   * Without a copy an unfinished task is held, and the steps left over of a finished one are
   * recorded as not run.
   *
   * `signals.stop` ends the run after the step that runs now; the task stays at that commit.
   */
  async run(taskId: string, signals: RunSignals = {}): Promise<RunOutcome> {
    await this.loadProposal();
    await this.loadRecording();
    const initial = this.taskRecord(taskId);
    const finished = TERMINAL_STATUSES.includes(initial.status);
    const work = await this.workLeft(taskId, finished);
    if (work === undefined) return this.outcome(taskId);
    const own = finished
      ? await this.stepsUnderOwnFiles(taskId, work.otherFiles)
      : await this.checkFiles(taskId);
    if (own !== undefined) return own.run(taskId, signals);

    this.runs += 1;
    const owner = `${this.runnerId}.${this.runs}`;
    const lease = this.store.acquireLease(taskId, owner, this.leaseTtlMs);
    if (!lease.ok) throw new TaskBusyError(taskId);
    // Renews the lease and notices a cancel from another process (decision 378).
    const watch = watchRun({
      store: this.store,
      taskId,
      owner,
      leaseTtlMs: this.leaseTtlMs,
      pollMs: this.cancelPollMs,
      quit: signals.quit,
    });

    const runner: RunnerState = {
      owner,
      started: false,
      actor: signals.actor,
      slotWaitedMs: signals.slotWaitedMs,
      stoppedBy: () =>
        signals.stop?.aborted === true ? signals.stoppedBy?.() : undefined,
    };
    if (lease.previous !== undefined) {
      // A takeover is always logged, even if this run then finds nothing to do.
      runner.takeover = lease.previous;
      this.store.transaction(() =>
        this.appendRunnerEvent(taskId, runner, "started"),
      );
    }
    let crashed = false;
    const at: RunAt = { during: "prepare workspace" };
    const stopping = () => {
      signals.look?.();
      return signals.stop?.aborted === true;
    };
    try {
      // A task that only owes its `finally` steps prepares no workspace: the steps run in the
      // task folder, which exists however the task ended.
      if (!finished) {
        try {
          await this.stepUntilSettled(taskId, runner, at, {
            signal: watch.signal,
            stopping,
          });
        } finally {
          // No agent process outlives the run that started it, a run that stops at a gate
          // included: the next turn loads or replays its session (decision 379).
          await this.driver.closeTask?.(taskId).catch(() => undefined);
        }
      }
      // The steps of `x-ofs.finally`, after the event of the end and before the run slot is
      // given up (the caller releases it when this returns).
      at.during = "finally";
      await this.runFinally(taskId, stopping, work.otherFiles);
      if (runner.started) this.appendRunnerEvent(taskId, runner, "stopped");
      const outcome = this.outcome(taskId);
      if (at.cut !== undefined) outcome.cut = at.cut;
      return outcome;
    } catch (error) {
      if (isSimulatedCrash(error)) {
        crashed = true;
      } else if (!(error instanceof LeaseLostError)) {
        this.recordError(taskId, runner, at.during, error);
      }
      throw error;
    } finally {
      watch.stop();
      this.roles.forget(taskId);
      if (!crashed) this.store.releaseLease(taskId, owner);
    }
  }

  /**
   * Steps the task until it finishes or stops waiting for something: a gate answer, or the time
   * the next run of a command stage is due. `at.during` is what an error of a step is logged
   * with (the phase it happened in). No step starts once `stopping` says so.
   */
  private async stepUntilSettled(
    taskId: string,
    runner: RunnerState,
    at: RunAt,
    signals: StepSignals,
  ): Promise<void> {
    const { signal, stopping } = signals;
    if (stopping()) return;
    const ask: WorkspaceRequest = {
      paths: this.store.paths,
      repositories: this.factory.repositories,
      taskId,
      request: this.taskRecord(taskId).request,
    };
    // One read of `task.created` answers both: the task this one is started on top of, whose
    // branch its workspace is prepared from (docs/delivery.md), and the name of its own branch,
    // decided when it was created. A task created before this was recorded has no name there and is prepared
    // on `ofs/<task id>` (decision 404).
    const created = this.store.eventsOf(taskId, ["task.created"]);
    const startAt = created[0]?.payload.startAt;
    const branch = taskCreatedBranch(created);
    Object.assign(ask, defined({ onto: taskOnto(created), branch, startAt }));
    const run = { taskId, owner: runner.owner, signal };
    // Loaded here: `ofs doctor` loads the executor and runs no task.
    const { lockAsk } = await import("./workspace-locks.js");
    const locks = lockAsk(this.store, run, this.lockTimes);
    ask.locks = locks;
    const workspace = await prepareWorkspace(
      this.store,
      this.workspaces,
      ask,
    ).catch((error: unknown) => {
      // A cancel or a quit ended the wait for a lock: nothing was begun, and nothing failed.
      if (stoppedFor(signal) === undefined) throw error;
      return undefined;
    });
    if (workspace === undefined) return;
    runner.workspace = workspace;
    await this.noticePush(taskId, runner, workspace);
    if (!(await this.setup(taskId, runner, at, signals))) return;
    while (!stopping()) {
      const task = this.taskRecord(taskId);
      if (TERMINAL_STATUSES.includes(task.status)) return;
      const pos = this.store.getPosition(taskId);
      at.during = pos.phase.kind;
      let commit: Commit | undefined;
      try {
        commit = await this.step(
          { task, workspace, signal, runner: runner.owner, locks },
          pos,
        );
      } catch (error) {
        // The work in flight was stopped for a cancel or a quit: that is no failure.
        const reason = stoppedFor(signal);
        if (reason === undefined || isSimulatedCrash(error)) throw error;
        this.recordStopped(
          taskId,
          runner,
          pos,
          workStopped(at.during, reason, error),
        );
        if (reason === "quit") at.cut = pos.phase.kind;
        return;
      }
      if (!commit) return; // waiting for a gate answer or for the next run of a command
      if (!this.commit(taskId, runner, pos, commit)) return;
      this.steps += 1;
      this.onStep?.({ taskId, step: commit.step, count: this.steps });
    }
  }

  /**
   * Before a run works on the task's branch: records commits it got since the last run let go of
   * it. No worker and no command of the task ran in between, so they are none of the task's own
   * (docs/delivery.md, "What the runtime notices"). Git is started only when the branch moved.
   */
  private async noticePush(
    taskId: string,
    runner: RunnerState,
    workspace: PreparedWorkspace,
  ): Promise<void> {
    const before = tipLeft(this.store, taskId);
    const tip = before === undefined ? undefined : branchTip(workspace);
    if (before === undefined || tip === undefined || tip === before) return;
    const { worktreePush } = await import("../deliver/pushed.js");
    const found = await worktreePush(this.commands, workspace.cwd, {
      before,
      tip,
      events: this.store.eventsOf(taskId, ["task.intervened"]),
    });
    this.store.transaction(() => {
      const lease = this.store.leaseOwner(taskId);
      if (!lease || lease.owner !== runner.owner)
        throw new LeaseLostError(taskId);
      const events = withoutRepeats(this.store, taskId, found);
      if (events.length === 0) return;
      if (!runner.started) this.appendRunnerEvent(taskId, runner, "started");
      this.store.append(taskId, events, { runId: rootRunId(taskId) });
    });
  }

  /**
   * The steps of `x-ofs.setup` the task still owes, after its workspace is prepared and before its
   * first stage (docs/execution.md). Returns false when the task does not go on: a step failed it,
   * it was cancelled while a step ran, or the runner stops.
   */
  private async setup(
    taskId: string,
    runner: RunnerState,
    at: RunAt,
    { signal, stopping }: StepSignals,
  ): Promise<boolean> {
    const steps = setupSteps(this.factory);
    if (steps.length === 0) return true;
    at.during = "setup";
    const result = await runSetupSteps({
      store: this.store,
      taskId,
      steps,
      commands: this.commands,
      signal,
      stopping,
      onStep: () =>
        this.store.transaction(() => {
          const lease = this.store.leaseOwner(taskId);
          if (!lease || lease.owner !== runner.owner)
            throw new LeaseLostError(taskId);
          if (!runner.started)
            this.appendRunnerEvent(taskId, runner, "started");
        }),
    });
    if (result.kind === "done") return true;
    if (result.kind === "failed") {
      // The task fails where it stands, so `ofs retry` resumes there and runs the setup again.
      const pos = this.store.getPosition(taskId);
      const failed = newEvent(
        "task.failed",
        { reason: result.reason, step: "setup" },
        this.scopeContext(pos),
      );
      this.commit(taskId, runner, pos, {
        step: "task.failed",
        position: pos,
        status: "failed",
        events: [failed],
      });
    }
    return false;
  }

  /**
   * The steps of `x-ofs.finally` the task's end still owes (docs/execution.md). Called after the
   * loop of `run`, and on a task that is already finished, which is how an end whose steps did
   * not all finish is completed by the next process that looks at the factory. So a stop may
   * leave the steps that have not started to that process. With `otherFiles` no step runs: the
   * ones left over are recorded as not run.
   */
  private async runFinally(
    taskId: string,
    stopping: () => boolean,
    otherFiles?: OtherFiles,
  ): Promise<void> {
    if (otherFiles !== undefined) {
      recordNotRun(this.store, taskId, otherFiles);
      return;
    }
    const steps = this.finally();
    if (steps.length === 0) return;
    await runFinallySteps({
      store: this.store,
      taskId,
      steps,
      commands: this.commands,
      stopping,
    });
  }

  /**
   * Whether the task is at an end whose steps have not all finished and can still run. An end
   * owes the steps of the factory the task ran under and no others: when this build is of other
   * files (a step declared after the task ended, a task from before digests), nothing is owed,
   * or a factory that gains a step would run it for every task it ever finished.
   */
  private finallyPending(taskId: string): boolean {
    const steps = this.finally();
    if (steps.length === 0) return false;
    if (factoryState(this.store, taskId).digest !== this.digest) return false;
    return pendingFinally(
      this.store.eventsOf(taskId, FINALLY_LOG_TYPES),
      steps,
    );
  }

  /**
   * What a run of the task has to do, or undefined when it is finished and its end owes nothing.
   * `otherFiles` is there when all that is left is to record steps as not run.
   */
  private async workLeft(
    taskId: string,
    finished: boolean,
  ): Promise<{ otherFiles?: OtherFiles } | undefined> {
    if (!finished || this.finallyPending(taskId)) return {};
    const otherFiles = await this.finallyUnderOtherFiles(taskId);
    return otherFiles === undefined ? undefined : { otherFiles };
  }

  /**
   * For a finished task with steps that never started and are not recorded as not run: the digest
   * it ran under and the digest of the factory's files now. Undefined when there are no such
   * steps, and when the files are the task's and only this build is older: a process with a build
   * of those files runs the steps.
   */
  private async finallyUnderOtherFiles(
    taskId: string,
  ): Promise<OtherFiles | undefined> {
    const { digest: from, continuedPast } = factoryState(this.store, taskId);
    if (from === undefined || from === this.digest) return undefined;
    const events = this.store.eventsOf(taskId, FINALLY_LOG_TYPES);
    // A task that went on past a change may have died before the names of its steps were logged.
    if (unrunSteps(events) === undefined && continuedPast === undefined)
      return undefined;
    const to = (await this.freshDigest?.()) ?? this.digest;
    return to === from ? undefined : { from, to };
  }

  /**
   * The task runs under the factory it started with or one that was accepted (257): a run on
   * other files throws. Returns the executor to go on with when the files changed and only closing
   * work is left, undefined when this one is right.
   */
  private async checkFiles(taskId: string): Promise<Executor | undefined> {
    const own = await checkFactoryDigest(this.store, taskId, {
      name: this.factory.name,
      digest: this.digest,
      fresh: this.freshDigest,
      closing: async (digest) => {
        const { onlyClosingLeft } = await import("./closing.js");
        const kept = await this.kept(digest);
        return kept !== undefined && onlyClosingLeft(this.store, taskId, kept);
      },
    });
    return own === undefined ? undefined : this.startedWith(own);
  }

  /**
   * For a finished task that still owes steps while the factory's files are others: the executor
   * of its own files, which runs them, and the event that says so. Undefined without a copy.
   */
  private async stepsUnderOwnFiles(
    taskId: string,
    otherFiles: OtherFiles | undefined,
  ): Promise<Executor | undefined> {
    if (otherFiles === undefined) return undefined;
    const own = await this.startedWith(otherFiles.from);
    if (own?.finallyPending(taskId))
      recordContinued(this.store, taskId, this.factory.name, otherFiles);
    return own;
  }

  /** The runtime's copy of the files with this digest. Its reader is loaded here: few runs need it. */
  private async kept(digest: string): Promise<EffectiveFactory | undefined> {
    const { keptFactory } = await import("./factory-copy.js");
    return keptFactory(this.store, digest, this.factory);
  }

  /**
   * An executor of the files with this digest, from the runtime's copy of them; undefined without
   * one. For closing work only, which takes no turn: this machine's roles are not applied to it.
   */
  private async startedWith(digest: string): Promise<Executor | undefined> {
    const factory = await this.kept(digest);
    if (factory === undefined) return undefined;
    const options: ExecutorOptions = {
      ...this.options,
      factory,
      factoryDigest: digest,
    };
    delete options.freshDigest;
    delete options.roles;
    return new Executor(options);
  }

  /** The factory's `x-ofs.finally` steps; an empty list when it declares none. */
  private finally(): FinallyStep[] {
    return finallySteps(this.factory);
  }

  outcome(taskId: string): RunOutcome {
    const task = this.taskRecord(taskId);
    const outcome: RunOutcome = {
      taskId,
      status: task.status,
      openGates: this.store.listGates({ taskId, status: "open" }),
    };
    if (task.failureReason !== undefined)
      outcome.failureReason = task.failureReason;
    if (TERMINAL_STATUSES.includes(task.status)) return outcome;
    const [hold] = attendedHolds(this.store, taskId);
    if (hold !== undefined) outcome.held = hold.message;
    return outcome;
  }

  // -------------------------------------------------------------------------
  // Commit
  // -------------------------------------------------------------------------

  /** Appends the step's events and checkpoint. Returns false when the task was closed meanwhile. */
  private commit(
    taskId: string,
    runner: RunnerState,
    before: Position,
    commit: Commit,
  ): boolean {
    return this.store.transaction(() => {
      const lease = this.store.leaseOwner(taskId);
      if (!lease || lease.owner !== runner.owner)
        throw new LeaseLostError(taskId);
      const task = this.taskRecord(taskId);
      // Cancelled while this step ran: drop the step, the loop stops.
      if (TERMINAL_STATUSES.includes(task.status)) return false;
      this.store.renewLease(taskId, runner.owner, this.leaseTtlMs);
      if (!runner.started) this.appendRunnerEvent(taskId, runner, "started");
      if (commit.turn) {
        const { sessionKey } = commit.turn;
        this.store.insertTurn(commit.turn);
        this.store.clearLiveTurn(taskId, sessionKey, runner.owner);
      }
      const status = commit.status ?? "running";
      this.store.append(
        taskId,
        [
          ...withoutRepeats(this.store, taskId, commit.events),
          newEvent("step.committed", {
            step: commit.step,
            status,
            position: commit.position,
          }),
        ],
        this.scopeContext(before),
      );
      commit.also?.();
      return true;
    });
  }

  private appendRunnerEvent(
    taskId: string,
    runner: RunnerState,
    what: "started" | "stopped",
  ): void {
    const context = { runId: rootRunId(taskId) };
    if (what === "started") {
      runner.started = true;
      const payload: PayloadMap["runner.started"] = { runner: runner.owner };
      if (runner.takeover !== undefined)
        payload.takeover = { previousRunner: runner.takeover };
      noteActor(payload, runner.actor);
      const events: NewEvent[] = [newEvent("runner.started", payload)];
      if (runner.slotWaitedMs !== undefined)
        events.push(newEvent("slot.waited", { waitedMs: runner.slotWaitedMs }));
      this.store.append(taskId, events, context);
    } else {
      const status = this.taskRecord(taskId).status;
      const payload: PayloadMap["runner.stopped"] = {
        runner: runner.owner,
        status,
      };
      const tip = runner.workspace && branchTip(runner.workspace);
      if (tip !== undefined) payload.branchTip = tip;
      // Only a stop ends a run whose task could go on; any other end is the task's own.
      if (status === "running" || status === "queued")
        noteActor(payload, runner.stoppedBy());
      this.store.append(taskId, [newEvent("runner.stopped", payload)], context);
    }
  }

  /** One `work.stopped` for the step a cancel or a quit stopped; status and position stay. */
  private recordStopped(
    taskId: string,
    runner: RunnerState,
    pos: Position,
    stopped: NewEvent,
  ): void {
    this.store.transaction(() => {
      const lease = this.store.leaseOwner(taskId);
      if (!lease || lease.owner !== runner.owner) return;
      if (!runner.started) this.appendRunnerEvent(taskId, runner, "started");
      const stage = "stage" in pos.phase ? pos.phase.stage : undefined;
      this.store.append(taskId, [stopped], this.scopeContext(pos, stage));
    });
  }

  private recordError(
    taskId: string,
    runner: RunnerState,
    during: string,
    error: unknown,
  ): void {
    try {
      this.store.transaction(() => {
        const lease = this.store.leaseOwner(taskId);
        if (!lease || lease.owner !== runner.owner) return;
        if (!runner.started) this.appendRunnerEvent(taskId, runner, "started");
        const message = error instanceof Error ? error.message : String(error);
        const cut = error instanceof Error ? turnCutOf(error) : undefined;
        const payload: PayloadMap["error"] = { during, message };
        if (cut) payload.cut = this.cutPayload(taskId, cut);
        const context = { runId: rootRunId(taskId) };
        this.store.append(taskId, [newEvent("error", payload)], context);
        if (payload.cut) this.failAfterCuts(taskId, payload.cut, context);
        if (error instanceof LockHeldError)
          this.failInPlace(taskId, message, context);
      });
    } catch {
      // Recording the error must not hide it.
    }
  }

  /** The cut, with the stage visit it belongs to (the position is unchanged by the error). */
  private cutPayload(taskId: string, cut: TurnCut): TurnCutPayload {
    const payload: TurnCutPayload = {
      limit: cut.limit,
      limitSeconds: cut.limitSeconds,
      lastActivityAt: cut.lastActivityAt,
    };
    if (cut.lastActivity !== undefined) payload.lastActivity = cut.lastActivity;
    const phase = this.store.getPosition(taskId).phase;
    if (phase.kind === "turn") {
      payload.stage = phase.stage;
      payload.visit = phase.visit;
    }
    return payload;
  }

  /**
   * Nothing else bounds how often a cut turn is asked again: the position is unchanged and the
   * next `run` issues the same turn (decision 211). After `MAX_TURN_CUTS` cuts in a row of one
   * stage visit, with no turn completed in it between them, the task fails instead.
   */
  private failAfterCuts(
    taskId: string,
    cut: TurnCutPayload,
    context: EventContext,
  ): void {
    const { stage, visit } = cut;
    if (stage === undefined || visit === undefined) return;
    const count = this.cutsInARow(taskId, stage, visit);
    if (count < MAX_TURN_CUTS) return;
    const limit =
      cut.limit === "max"
        ? `x-ofs.turn.maxSeconds ${cut.limitSeconds} s, the hard limit on a turn's wall time`
        : `x-ofs.turn.stallSeconds ${cut.limitSeconds} s, the agent showing no activity`;
    const reason = `stage ${stage} had ${count} turns cut in a row in visit ${visit} with none completed between them (${MAX_TURN_CUTS} is the limit); each was cut by ${limit}`;
    this.failInPlace(taskId, reason, context);
  }

  /** Fails the task where it stands, so `ofs retry` goes on from there. */
  private failInPlace(
    taskId: string,
    reason: string,
    context: EventContext,
  ): void {
    const position = this.store.getPosition(taskId);
    this.store.append(
      taskId,
      [
        newEvent("task.failed", { reason, step: position.phase.kind }, context),
        newEvent("step.committed", {
          step: "task.failed",
          status: "failed",
          position,
        }),
      ],
      context,
    );
  }

  /**
   * Cuts of this stage visit back to the last turn that completed in it. The cut being recorded
   * is already in the log (the same transaction appended it), so it counts itself.
   */
  private cutsInARow(taskId: string, stage: string, visit: number): number {
    const events = this.store.events(taskId);
    let count = 0;
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i];
      if (event === undefined) continue;
      if (
        event.type === "turn.completed" &&
        event.stage === stage &&
        event.payload.visit === visit
      ) {
        break;
      }
      const earlier = event.type === "error" ? event.payload.cut : undefined;
      if (earlier?.stage === stage && earlier.visit === visit) count += 1;
    }
    return count;
  }

  // -------------------------------------------------------------------------
  // Event contexts
  // -------------------------------------------------------------------------

  private workerContext(
    runId: string,
    workerId: string,
    stage?: string,
  ): EventContext {
    const context: EventContext = { runId, worker: workerId };
    const worker = this.roles.ofRun(runId).workers[workerId];
    if (worker) {
      context.adapter = worker.harness.type;
      context.model = worker.harness.model;
    }
    if (stage !== undefined) context.stage = stage;
    return context;
  }

  /** Context of the scope worker's own events (edges, gate decisions, scope enter/leave). */
  private scopeContext(pos: Position, stage?: string): EventContext {
    const frame = top(pos);
    return this.workerContext(frame.runId, frame.worker, stage);
  }

  /** Context of a stage's events: the scope's run when inline, the stage's own child run otherwise. */
  private stageContext(
    taskId: string,
    pos: Position,
    stage: Stage,
    visit: number,
  ): EventContext {
    const frame = top(pos);
    const runId =
      stage.worker === frame.worker
        ? frame.runId
        : `${taskId}/${stage.name}@${visit}`;
    return this.workerContext(runId, stage.worker, stage.name);
  }

  // -------------------------------------------------------------------------
  // Steps
  // -------------------------------------------------------------------------

  /**
   * Computes the next step from a committed position. Returns undefined while a gate is open,
   * while a command stage waits for the time its next run is due, while the agent of the next
   * turn is at its usage limit, and while no agent is named that may do that turn.
   */
  private async step(rs: RunState, pos: Position): Promise<Commit | undefined> {
    const limit = limitStep(this.store, rs.task);
    if (limit === "wait") return undefined;
    if (limit === "over")
      return { step: "limit.over", position: pos, events: [] };
    try {
      const phase = pos.phase;
      this.roles.beforeStep(rs.task.id, phase.kind);
      switch (phase.kind) {
        case "edges":
          return await this.stepEdges(rs, pos, phase);
        case "enter":
          return await this.stepEnter(rs, pos, phase);
        case "turn":
          return await this.stepTurn(rs, pos, phase);
        case "command":
          return await this.stepCommand(rs, pos, phase);
        case "checks":
          return await this.stepChecks(rs, pos, phase);
        case "gates":
          return await this.stepGates(rs, pos, phase);
        case "wait":
          return await this.stepWait(rs, pos, phase);
        case "done":
          return this.fail(
            pos,
            pos,
            "internal: a finished position was run again",
            [],
          );
      }
    } catch (error) {
      return this.stepStopped(rs, pos, error);
    }
  }

  /** What a step that threw comes to: a failure, a wait, or a hold; any other error goes on. */
  private stepStopped(
    rs: RunState,
    pos: Position,
    error: unknown,
  ): Commit | undefined {
    if (error instanceof ConfigError)
      return this.fail(pos, pos, error.message, []);
    const stage = "stage" in pos.phase ? pos.phase.stage : undefined;
    if (error instanceof AgentLimitError)
      return this.turnLimited(rs, pos, error);
    if (!(error instanceof NoAgentError)) throw error;
    const run = { taskId: rs.task.id, owner: rs.runner };
    recordHeld(this.store, run, error, stage);
    return undefined;
  }

  /**
   * What a turn whose agent is at its limit comes to: a review goes to another reviewer when one
   * is free, and any other turn waits. Position and turn stay: the prompt of a review holds what
   * the earlier ones found, and who took over is read from the log.
   */
  private turnLimited(
    rs: RunState,
    pos: Position,
    error: AgentLimitError,
  ): Commit {
    const { phase } = pos;
    const next =
      phase.kind === "turn"
        ? this.otherReviewer(rs, pos, phase, error)
        : undefined;
    const context = this.scopeContext(
      pos,
      "stage" in phase ? phase.stage : undefined,
    );
    const wait = beginWait(error, context, next?.others);
    if (next?.events === undefined) return { ...wait, position: pos };
    const refused = error.refusal === undefined ? [] : wait.events;
    return {
      step: "review.assigned",
      position: pos,
      events: [...refused, ...next.events],
    };
  }

  /** Who takes over the review of a turn whose agent is at its limit; undefined for any other turn. */
  private otherReviewer(
    rs: RunState,
    pos: Position,
    { stage: name, visit }: TurnPhase,
    { wait }: AgentLimitError,
  ): TakenOver | undefined {
    const stage = this.leaf(name);
    const { review } = this.settings(stage);
    const { driver } = this;
    if (!review || !(driver instanceof LimitedDriver)) return undefined;
    const { id } = rs.task;
    const roles = this.roles.of(id);
    return roles.review.takeOver({
      factory: { ...this.factory, workers: roles.workers },
      store: this.store,
      taskId: id,
      stage,
      settings: review,
      visit,
      context: this.stageContext(id, pos, stage, visit),
      // The agent that has just refused is at its limit, whatever the time of the next try.
      limitInTheWay: (worker) =>
        driver.limitKey(worker) === wait.agent
          ? wait
          : driver.inTheWay(worker, id),
    });
  }

  private async stepEdges(
    rs: RunState,
    pos: Position,
    phase: EdgesPhase,
  ): Promise<Commit> {
    const stopped = this.stopsHere(rs, pos, phase.from);
    if (stopped) return stopped;
    const frame = top(pos);
    const scope = this.graph.scope(frame.scope);
    const from =
      phase.from !== undefined ? this.graph.stage(phase.from) : undefined;
    const edges = from ? from.to : scope.start;
    const fromName = from?.name ?? "start";
    const options: EdgeOption[] = edges.map((e) =>
      defined({ to: e.to, when: e.when }),
    );
    const ctx = this.scopeContext(pos, from?.name);

    const direct = await this.followWithoutTurn(rs, pos, edges, options);
    if (direct) return direct;

    const maxAttempts = from
      ? this.settings(from).maxAttempts
      : this.defaults().maxAttempts;
    const worker = this.worker(frame.worker, rs.task.id);
    const promptInput: Parameters<typeof edgePrompt>[0] = {
      request: rs.task.request,
      scope: scope.name,
      from,
      edges,
      stack: pos.stack,
    };
    if (phase.followUp !== undefined)
      promptInput.retry = this.store.readText(phase.followUp);
    const asked = await this.turn(rs, {
      kind: "edge",
      worker,
      sessionKey: this.workerKey(rs.task.id, worker.id),
      prompt: edgePrompt(promptInput),
      context: ctx,
      meta: {
        stage: from?.name,
        scope: scope.name,
        attempt: phase.attempt,
      },
      // An edge choice belongs to no stage: the factory's default limits apply.
      limits: turnLimits(this.defaults().turn),
    });
    // A turn whose changes were undone is asked again: its choice was made on files that are gone.
    const parsed = unlessUndone(asked.undone, () =>
      parseEdgeReply(asked.result.text, edges.length),
    );
    if (!parsed.ok) {
      const events = [
        ...asked.events,
        newEvent(
          "edge.rejected",
          {
            scope: scope.name,
            from: fromName,
            attempt: phase.attempt,
            reason: parsed.error,
            options,
          },
          ctx,
        ),
      ];
      const nextPhase: EdgesPhase = {
        kind: "edges",
        attempt: phase.attempt + 1,
        followUp: this.store.putText(
          `Your previous answer was not accepted: ${parsed.error}. Answer with a number from the list.`,
        ),
      };
      if (phase.from !== undefined) nextPhase.from = phase.from;
      const next = withPhase(pos, nextPhase);
      if (phase.attempt > maxAttempts) {
        return this.fail(
          pos,
          next,
          `no valid transition chosen after ${fromName} in scope ${scope.name} (asked ${phase.attempt} times): ${parsed.error}`,
          events,
          asked.turn,
        );
      }
      return {
        step: "edge.rejected",
        position: next,
        events,
        turn: asked.turn,
      };
    }
    const edge = edgeAt(edges, parsed.value.index, fromName);
    const choice = defined({
      how: "model" as const,
      choice: parsed.value.index,
      reason: parsed.value.reason,
    });
    return this.follow(rs, pos, edge.to, {
      choice,
      options,
      turnEvents: asked.events,
      turn: asked.turn,
      moved: edgeTargetMoved(edge),
    });
  }

  /**
   * The edge lists the runtime follows with no turn at all: one whose edges carry conditions on
   * a stage's output or on a gate's answer (whatever its length, decision 245), and a list of one
   * unconditional edge (decision 17). Undefined when the scope worker has to choose.
   */
  private async followWithoutTurn(
    rs: RunState,
    pos: Position,
    edges: readonly Edge[],
    options: EdgeOption[],
  ): Promise<Commit | undefined> {
    if (edges.some((edge) => edgeCondition(edge) !== undefined))
      return this.followByOutput(rs, pos, edges, options);
    const only = edges.length === 1 ? edges[0] : undefined;
    if (only === undefined) return undefined;
    return this.follow(rs, pos, only.to, {
      choice: { how: "code" },
      options,
      turnEvents: [],
      turn: undefined,
      moved: edgeTargetMoved(only),
    });
  }

  /**
   * Follows an edge list by the outputs of a stage or by the answer a person gave at one of its
   * gates (`x-ofs.when`): the first edge whose condition holds, else the edge without one, else
   * the task fails with every condition and the value it saw. No turn is asked. A gate's answer
   * is read from the task's log, never from the gate's row (decision 254).
   */
  private async followByOutput(
    rs: RunState,
    pos: Position,
    edges: readonly Edge[],
    options: EdgeOption[],
  ): Promise<Commit> {
    const fromName =
      (pos.phase.kind === "edges" ? pos.phase.from : undefined) ?? "start";
    const picked = chooseByCondition(
      edges,
      fromName,
      edgeFacts(this.store, rs.task.id),
    );
    if ("failed" in picked) return this.fail(pos, pos, picked.failed, []);
    const edge = edgeAt(edges, picked.choice, fromName);
    const choice = defined({
      how: "output" as const,
      choice: picked.choice,
      reason: picked.reason,
      condition: picked.condition,
    });
    return this.follow(rs, pos, edge.to, {
      choice,
      options,
      turnEvents: [],
      turn: undefined,
      moved: edgeTargetMoved(edge),
    });
  }

  /**
   * Whether an edge after a gate's answer sends the work back: into a stage the task entered
   * no later than the one it leaves (`isBehind`), or after an answer the gate declares as a
   * rework (`x-ofs.rework`), wherever it leads.
   */
  private sentBack(rs: RunState, pos: Position, target: string): boolean {
    const from = pos.phase.kind === "edges" ? pos.phase.from : undefined;
    if (from === undefined) return false;
    const started = this.store.eventsOf(rs.task.id, STAGE_START_EVENTS);
    if (isBehind(started, from, target)) return true;
    const stage = this.graph.stage(from);
    return answersOf(top(pos), from).some((a) =>
      declaredRework(stage, a.gate, a.choice),
    );
  }

  /**
   * Where an edge that names `asked` leads: there, or, for an edge after a gate's answer, to the
   * stage that makes the task's proof plan when an answer changed the criteria since that plan
   * (`stageToPlanAgain`). `mark` is what `edge.chosen` then says of the stage the edge names.
   */
  private route(
    rs: RunState,
    pos: Position,
    asked: string,
    decision: EdgeDecision,
  ): EdgeRoute {
    const from = pos.phase.kind === "edges" ? pos.phase.from : undefined;
    const answered = answersOf(top(pos), from).length > 0;
    // An edge the visit-limit gate let through keeps its stage: the extra visit is that stage's.
    if (!answered || asked === "end" || decision.atLimit !== undefined)
      return { target: asked, mark: {} };
    const plan = stageToPlanAgain(
      this.factory,
      this.store.events(rs.task.id),
      this.graph.siblingsOf(asked),
      asked,
    );
    return plan === undefined
      ? { target: asked, mark: {} }
      : { target: plan, mark: { insteadOf: asked } };
  }

  /** Takes an edge to `target` (a sibling stage, or `end` of the current scope). */
  private async follow(
    rs: RunState,
    pos: Position,
    asked: string,
    decision: EdgeDecision,
  ): Promise<Commit> {
    const { choice, options, turnEvents, turn } = decision;
    // Criteria changed since the proof plan: the plan stage first. It is entered like any stage,
    // so it counts as a visit of it and its own visit limit holds.
    const { target, mark } = this.route(rs, pos, asked, decision);
    const frame = top(pos);
    const from = pos.phase.kind === "edges" ? pos.phase.from : undefined;
    // An edge of `start` leaves no stage that could be sent back to, so it starts no such round.
    const moved = decision.moved && from !== undefined && target === asked;
    const plan = this.planEdge(rs, from, target, { ...decision, moved });
    // A stage that reached its limit and asks for a gate holds the edge until a person answers.
    if (plan.held)
      return this.openVisitLimitGate(pos, target, decision, plan.held);
    const afterGates = answersOf(frame, from).map(
      (a) => `${a.stage}/${a.gate}`,
    );
    const kickback =
      afterGates.length > 0 &&
      target !== "end" &&
      this.sentBack(rs, pos, target);
    const chosen: PayloadMap["edge.chosen"] = {
      scope: frame.scope,
      from: from ?? "start",
      to: target,
      ...choice,
      options,
      kickback,
      ...mark,
    };
    if (afterGates.length > 0) chosen.afterGates = afterGates;
    if (decision.atLimit !== undefined) chosen.atVisitLimit = decision.atLimit;
    if (plan.startsRound) chosen.targetMoved = true;
    const events: NewEvent[] = [
      ...turnEvents,
      newEvent("edge.chosen", chosen, this.scopeContext(pos, from)),
    ];
    const withTurn = (c: Commit): Commit => (turn ? { ...c, turn } : c);

    if (target !== "end") {
      return withTurn({
        step: "edge",
        position: withPhase(pos, enterPhase(target, decision.atLimit)),
        events,
      });
    }
    const next = clone(pos);
    next.stack.pop();
    const result = this.scopeResult(frame, from);
    events.push(
      newEvent(
        "scope.left",
        { scope: frame.scope, endedAt: from ?? "start", result },
        this.scopeContext(pos),
      ),
    );
    if (next.stack.length === 0) {
      events.push(
        newEvent("task.completed", { result }, this.scopeContext(pos)),
      );
      return withTurn({
        step: "task.completed",
        position: { stack: pos.stack, phase: { kind: "done" } },
        status: "completed",
        events,
      });
    }
    const parent = top(next);
    const visit = frame.wrapperVisit ?? 1;
    parent.results[frame.scope] = { visit, outputs: result };
    const wrapper = this.graph.stage(frame.scope);
    events.push(
      newEvent(
        "stage.ended",
        { visit, headCommit: await this.head(rs) },
        this.stageContext(rs.task.id, next, wrapper, visit),
      ),
    );
    next.phase = this.normalizeGates(wrapper, {
      kind: "gates",
      stage: wrapper.name,
      visit,
      index: 0,
      skip: [],
      attempt: 1,
    });
    return withTurn({ step: "scope.left", position: next, events });
  }

  /** A stage the task is about to enter, with what the log says of it (`visit-entry.ts`). */
  private entryAsk(taskId: string, stage: Stage): EntryAsk {
    return {
      graph: this.graph,
      stage,
      visits: this.store.visitCount(taskId, stage.name),
      maxVisits: this.settings(stage).maxVisits,
      events: () => this.store.eventsOf(taskId, ENTRY_EVENTS),
    };
  }

  /** Whether the gate at a visit limit holds an edge, and whether the edge starts a round the target caused. */
  private planEdge(
    rs: RunState,
    from: string | undefined,
    target: string,
    { moved, atLimit }: Pick<EdgeDecision, "moved" | "atLimit">,
  ): EntryPlan {
    if (target === "end") return { startsRound: false };
    // The gate let the edge through: the limit is not looked at again.
    if (atLimit !== undefined) return { startsRound: moved };
    return planEntry(this.entryAsk(rs.task.id, this.graph.stage(target)), {
      moved,
      edgeFrom: from ?? "start",
    });
  }

  /**
   * The gate the runtime opens instead of failing the task when this edge would enter a stage one
   * more time than its limit allows and the stage asks for a gate
   * (`x-ofs.atVisitLimit: { gate: true, accept: <stage or end> }`, docs/execution.md). No turn is
   * made: the person sees the limit, the edge that was about to be taken and who chose it, and the
   * outputs of the stage the edge leaves. When the target conflicts with the work once more than
   * its bound allows, nobody may accept it.
   */
  private openVisitLimitGate(
    pos: Position,
    target: string,
    decision: EdgeDecision,
    held: NonNullable<EntryPlan["held"]>,
  ): Commit {
    const { accept } = atVisitLimit(this.graph.stage(target));
    const frame = top(pos);
    const from = pos.phase.kind === "edges" ? pos.phase.from : undefined;
    const pending: PendingLimitEdge = {
      from: from ?? "start",
      to: target,
      ...held,
      choice: decision.choice,
      options: decision.options,
    };
    if (accept !== undefined && held.maxTargetRounds === undefined)
      pending.accept = accept;
    // The gate belongs to the stage the edge leaves; a scope's `start` is no stage, so a start
    // edge opens it on the limited stage itself (340).
    const on = from ?? target;
    const result = frame.results[on];
    const commit = this.heldAtLimit(pos, pending, {
      at: { stage: on, visit: result?.visit ?? held.visit },
      presented: JSON.stringify(result?.outputs ?? null, null, 2),
      before: decision.turnEvents,
    });
    if (decision.turn) commit.turn = decision.turn;
    return commit;
  }

  /** The step that opens the gate at a visit limit and leaves the task waiting there. */
  private heldAtLimit(
    pos: Position,
    pending: PendingLimitEdge,
    held: {
      at: Parameters<typeof visitLimitWait>[2];
      presented: string;
      before: NewEvent[];
    },
  ): Commit {
    const opened = visitLimitGate(
      this.store.newGateId(),
      pending,
      top(pos).worker,
      held.presented,
    );
    opened.targets = this.targets;
    const context = this.scopeContext(pos, held.at.stage);
    return {
      step: "gate.opened",
      position: withPhase(pos, visitLimitWait(opened, pending, held.at)),
      status: "waiting_gate",
      events: [...held.before, newEvent("gate.opened", opened, context)],
    };
  }

  /**
   * The answer at that gate when a delivery's return is held and no edge: `again` enters the stage
   * with its repair, and `stop` fails the task, whose retry opens the gate again.
   */
  private afterReturnGate(
    pos: Position,
    phase: WaitPhase,
    pending: PendingLimitEdge,
    resumed: PayloadMap["gate.resumed"],
  ): Commit {
    const context = this.scopeContext(pos, phase.stage);
    const enter: EnterPhase = {
      kind: "enter",
      stage: pending.to,
      repair: phase.repair,
    };
    if (resumed.atVisitLimit === undefined)
      return this.fail(
        pos,
        withPhase(pos, { ...enter, held: pending }),
        visitLimitReason(pending.to, pending, true),
        [newEvent("gate.resumed", resumed, context)],
      );
    return {
      step: "gate.resumed",
      position: withPhase(pos, { ...enter, atLimitGate: true }),
      events: [newEvent("gate.resumed", resumed, context)],
    };
  }

  /**
   * The answer to the visit-limit gate: `again` takes the edge that was held and allows one more
   * round, `accept` takes the forward edge the limited stage names, `stop` fails the task with
   * today's reason plus the gate (docs/execution.md). The limit itself never changes.
   */
  private async afterVisitLimitGate(
    rs: RunState,
    pos: Position,
    phase: WaitPhase,
    gate: GateRecord,
  ): Promise<Commit> {
    const pending = phase.limit;
    const action = pending && visitLimitAction(pending, gate.choice);
    if (!pending || !action) {
      return this.fail(
        pos,
        pos,
        `internal: gate ${gate.id} of stage ${phase.stage} holds no edge to take`,
        [],
      );
    }
    const { choice } = pending;
    const resuming: PayloadMap["gate.resumed"] = {
      gateId: gate.id,
      gate: gate.gate,
      mode: "limit",
    };
    const context = this.scopeContext(pos, phase.stage);
    const answered = (answer: VisitLimitEdgePayload["answer"]) => ({
      answer,
      stage: pending.to,
      visit: pending.visit,
      maxVisits: pending.maxVisits,
    });
    if (choice === undefined) {
      if (action.kind === "edge") resuming.atVisitLimit = answered("again");
      return this.afterReturnGate(pos, phase, pending, resuming);
    }
    const resumed = newEvent("gate.resumed", resuming, context);
    const at: EdgesPhase = { kind: "edges", attempt: 1 };
    if (pending.from !== "start") at.from = pending.from;
    if (action.kind === "stop") {
      // `ofs retry` continues from the step the gate replaced: the edge is chosen again and, with
      // the limit still reached, the gate opens again for a new decision.
      return this.fail(
        pos,
        withPhase(pos, at),
        visitLimitReason(pending.to, pending, true),
        [resumed],
      );
    }
    return await this.follow(rs, withPhase(pos, at), action.to, {
      choice: action.again ? choice : { how: "limit" },
      options: pending.options,
      turnEvents: [resumed],
      turn: undefined,
      moved: pending.maxTargetRounds !== undefined,
      atLimit: answered(action.answer),
    });
  }

  /** How far an answer said the task runs; undefined when none did. */
  private runTo(taskId: string): StandingRunTo | undefined {
    return standingRunTo(this.store.eventsOf(taskId, RUN_TO_EVENTS));
  }

  /**
   * What the task does before the edges of a stage it stops after: it completes there
   * (`stopAfterStage`), or the runtime opens its gate where the task has run as far as an answer
   * said (`ofs answer --to`, docs/execution.md). Undefined when the task goes on.
   */
  private stopsHere(
    rs: RunState,
    pos: Position,
    from: string | undefined,
  ): Commit | undefined {
    if (from === undefined) return undefined;
    if (from === this.stopAfterStage) return this.stopAfter(pos, from);
    const stage = this.graph.stage(from);
    const runTo = this.runTo(rs.task.id);
    const at = reachedAt(runTo, stage, this.checkpoints);
    if (runTo === undefined || at === undefined) return undefined;
    const result = top(pos).results[from];
    const opened = runToGate(this.store.newGateId(), stage, runTo, {
      at,
      presented: JSON.stringify(result?.outputs ?? null, null, 2),
    });
    opened.targets = this.targets;
    return {
      step: "gate.opened",
      position: withPhase(pos, {
        kind: "wait",
        gateId: opened.gateId,
        stage: from,
        gate: RUN_TO_GATE,
        visit: result?.visit ?? 1,
        mode: "completion",
        attempt: 1,
        index: stage.gates.length,
        requested: [],
        skip: [],
      }),
      status: "waiting_gate",
      events: [newEvent("gate.opened", opened, this.scopeContext(pos, from))],
    };
  }

  /**
   * The answer at that gate: `iterate` enters the stage again, past its visit limit (the visit is
   * still counted), and `continue` goes on to the stage's edges. The note reaches the next prompt
   * like the text of any answer (`wordsBefore`).
   */
  private afterRunToGate(
    pos: Position,
    phase: WaitPhase,
    gate: GateRecord,
  ): Commit {
    const next = clone(pos);
    top(next).gateAnswers[`${gate.stage}/${gate.gate}`] = answerOf(
      gate,
      phase.visit,
    );
    next.phase =
      gate.choice === ITERATE
        ? { kind: "enter", stage: phase.stage, force: true }
        : { kind: "edges", from: phase.stage, attempt: 1 };
    return {
      step: "gate.resumed",
      position: next,
      events: [
        newEvent(
          "gate.resumed",
          { gateId: gate.id, gate: gate.gate, mode: phase.mode },
          this.scopeContext(pos, phase.stage),
        ),
      ],
    };
  }

  /** `stopAfterStage`: the stage is done; the task completes with its outputs. */
  private stopAfter(pos: Position, stage: string): Commit {
    const result: Json = {
      stages: { [stage]: top(pos).results[stage]?.outputs ?? null },
      endedAt: stage,
    };
    return {
      step: "task.completed",
      position: { stack: pos.stack, phase: { kind: "done" } },
      status: "completed",
      events: [newEvent("task.completed", { result }, this.scopeContext(pos))],
    };
  }

  private scopeResult(frame: Frame, endedAt: string | undefined): Json {
    const stages: JsonObject = {};
    for (const [name, r] of Object.entries(frame.results))
      stages[name] = r.outputs;
    return endedAt !== undefined ? { stages, endedAt } : { stages };
  }

  private async stepEnter(
    rs: RunState,
    pos: Position,
    phase: EnterPhase,
  ): Promise<Commit> {
    const taskId = rs.task.id;
    const stage = this.graph.stage(phase.stage);
    const settings = this.settings(stage);
    const frame = top(pos);
    // Stopped at the gate of a delivery's return and retried: that gate opens again.
    if (phase.held !== undefined)
      return this.returnGate(rs, pos, phase.held, phase.repair, []);
    const ask = this.entryAsk(taskId, stage);
    const count = ask.visits + 1;
    const ctx = this.stageContext(taskId, pos, stage, count);
    // A stage past its limit fails here only when it asks for no gate: the gate holds an edge or
    // a delivery's return before it is taken, and `again` sets `atLimitGate` for its own stage and
    // lets the other stages of its round through.
    const entry = enterStage(ask, {
      again: phase.atLimitGate === true,
      force: phase.force === true,
    });
    if ("refused" in entry)
      return this.fail(pos, pos, visitLimitReason(stage.name, entry.refused), [
        newEvent("visit.limit", entry.refused, ctx),
      ]);
    if (!this.factory.workers[stage.worker]) {
      return this.fail(
        pos,
        pos,
        `stage ${stage.name} is staffed by unknown worker ${stage.worker}`,
        [],
      );
    }
    const refused = this.startRefusal(taskId, stage);
    if (refused !== undefined) return this.fail(pos, pos, refused, []);
    const started: PayloadMap["stage.started"] = {
      visit: count,
      kind: stage.kind,
      mode: stage.worker === frame.worker ? "inline" : "child",
      headCommit: await this.head(rs),
      baseCommit: rs.workspace.baseCommit,
    };
    // A command stage opens no session: the runtime runs a command instead of an agent turn.
    const run = runSettings(stage);
    if (stage.kind === "leaf" && run === undefined)
      started.session = settings.session;
    const events: NewEvent[] = [
      newEvent("visit.counted", entry.counted, ctx),
      newEvent("stage.started", started, ctx),
    ];
    const next = clone(pos);
    if (stage.kind === "scope") {
      next.stack.push({
        scope: stage.name,
        worker: stage.scope.worker,
        runId: ctx.runId,
        wrapperVisit: count,
        results: {},
        gateAnswers: {},
      });
      const [first, ...rest] = phase.path ?? [];
      next.phase =
        first !== undefined
          ? { kind: "enter", stage: first, path: rest }
          : { kind: "edges", attempt: 1 };
      events.push(
        newEvent(
          "scope.entered",
          { scope: stage.name },
          this.workerContext(ctx.runId, stage.scope.worker, stage.name),
        ),
      );
      return { step: "scope.entered", position: next, events };
    }
    if (run !== undefined) {
      next.phase = { kind: "command", stage: stage.name, visit: count };
      return { step: "stage.started", position: next, events };
    }
    const words = wordsBefore(this.store.eventsOf(taskId, GATE_WORDS_EVENTS));
    // A delivering stage entered again at the commit it delivered last makes no turn: the words
    // of that delivery are its outputs, and its checks and the delivery follow (832).
    const kept = keptWords({
      spec: settings.deliver,
      repair: phase.repair,
      told: words.length > 0,
      events: this.store.events(taskId),
      head: started.headCommit,
      earlier: this.store.outputs(taskId)[stage.name]?.outputs,
    });
    const turn: TurnPhase = {
      kind: "turn",
      stage: stage.name,
      visit: count,
      attempt: 1,
      requested: [],
      ...defined({ repair: phase.repair }),
    };
    next.phase =
      kept === undefined
        ? this.told(
            await this.reviewOrTurn(rs, stage, turn, events, ctx),
            words,
          )
        : { ...checksOf(turn), outputs: kept };
    return { step: "stage.started", position: next, events };
  }

  /**
   * Why the stage may not start: one that collects evidence starts only after a person approved
   * the proof plan, and one that checks a merged change only for `ofs qa check`.
   */
  private startRefusal(taskId: string, stage: Stage): string | undefined {
    return (
      evidenceStartRefusal(stage, () => this.store.events(taskId)) ??
      this.check?.checkStartRefusal(this.store, taskId, stage)
    );
  }

  /**
   * The first phase of a stage that answers with a text led to. A stage's own prompt holds them
   * (`stepTurn`); a prompt written here (a review's) gets them at its end.
   */
  private told(phase: Phase, words: readonly GateWords[]): Phase {
    if (words.length === 0 || phase.kind !== "turn" || !phase.followUp)
      return phase;
    const prompt = withWords(this.store.readText(phase.followUp), words);
    return { ...phase, followUp: this.store.putText(prompt) };
  }

  /**
   * The first phase of a stage an agent works: its turn, or for a review stage what the risk
   * tier decides — no reviewer turn at all, or a reviewer chosen here. The plan's events are
   * added to `events`.
   */
  private async reviewOrTurn(
    rs: RunState,
    stage: LeafStage,
    turn: TurnPhase,
    events: NewEvent[],
    ctx: EventContext,
  ): Promise<Position["phase"]> {
    const settings = this.settings(stage);
    if (checksMerged(stage))
      return this.checkTurn(rs, stage, turn, events, ctx);
    if (!settings.review) return turn;
    const roles = this.roles.of(rs.task.id);
    const entered = events.find((event) => event.type === "visit.counted");
    const { driver } = this;
    const plan = await roles.review.plan({
      entry: entered?.payload,
      factory: { ...this.factory, workers: roles.workers },
      store: this.store,
      taskId: rs.task.id,
      request: rs.task.request,
      stage,
      settings: settings.review,
      visit: turn.visit,
      maxVisits: settings.maxVisits,
      workspace: rs.workspace,
      protocol: stageProtocol(stage, settings.outputSchema, stage.gates),
      context: ctx,
      limitInTheWay: (worker) =>
        driver instanceof LimitedDriver
          ? driver.inTheWay(worker, rs.task.id)
          : undefined,
      decisions: this.openDecisionLines(rs.task.id),
    });
    events.push(...plan.events);
    return plan.kind === "skip"
      ? { ...checksOf(turn), outputs: plan.outputs }
      : { ...turn, followUp: this.store.putText(plan.prompt) };
  }

  /**
   * The first phase of a stage that checks a merged change: who checks is chosen once in the task,
   * and a stage entered again after its first answer was recorded goes on with the second step.
   */
  private checkTurn(
    rs: RunState,
    stage: LeafStage,
    turn: TurnPhase,
    events: NewEvent[],
    ctx: EventContext,
  ): TurnPhase {
    const { store, check, driver } = this;
    const taskId = rs.task.id;
    if (check === undefined) return turn;
    if (check.checkerOf(store, taskId, stage) === undefined) {
      const roles = this.roles.of(taskId);
      const chosen = roles.review.checker({
        factory: { ...this.factory, workers: roles.workers },
        store,
        taskId,
        checked: check.checkedEvents(store, taskId, stage),
        stage,
        visit: turn.visit,
        context: ctx,
        limitInTheWay: (worker) =>
          driver instanceof LimitedDriver
            ? driver.inTheWay(worker, taskId)
            : undefined,
      });
      events.push(...chosen);
    }
    const again = check.checkAgainPrompt(store, taskId, stage);
    return again === undefined
      ? turn
      : { ...turn, followUp: store.putText(again) };
  }

  /** The turns of a review run on the reviewer recorded when the visit started, those of a check on who checks. */
  private assignedTo(
    taskId: string,
    stage: LeafStage,
    visit: number,
  ): Parameters<ReviewPolicy["reviewer"]>[1] | undefined {
    if (!this.settings(stage).review)
      return this.check?.checkerOf(this.store, taskId, stage);
    const { review } = this.roles.of(taskId);
    return review.assigned(this.store, taskId, stage.name, visit);
  }

  private async stepTurn(
    rs: RunState,
    pos: Position,
    phase: TurnPhase,
  ): Promise<Commit> {
    const stage = this.leaf(phase.stage);
    const settings = this.settings(stage);
    const frame = top(pos);
    const assigned = this.assignedTo(rs.task.id, stage, phase.visit);
    const worker = this.stageWorker(stage.worker, rs.task.id, assigned);
    const stageCtx = this.stageContext(rs.task.id, pos, stage, phase.visit);
    const ctx = assigned
      ? { ...stageCtx, adapter: assigned.adapter, model: assigned.model }
      : stageCtx;
    const requestable = stage.gates.filter(
      (g) => !phase.requested.includes(g.name),
    );
    const sessionKey = this.stageKey(rs.task.id, stage, phase.visit, settings);
    // The task's documents are material of the task, like its request: carried by the first
    // prompt of a session, and once more when one was attached while the session was open. Their
    // copies in the scratch folder are put right before every turn, whatever its prompt carries.
    const documents = this.turnDocuments(rs, sessionKey, phase.visit, ctx);
    const prompt = phase.followUp
      ? withDocuments(this.store.readText(phase.followUp), documents.section)
      : stagePrompt({
          request: rs.task.request,
          repair: phase.repair ? this.store.readText(phase.repair) : undefined,
          stage,
          stack: pos.stack,
          words: wordsBefore(
            this.store.eventsOf(rs.task.id, GATE_WORDS_EVENTS),
            { stage: stage.name, visit: phase.visit },
          ),
          outputSchema: settings.outputSchema,
          requestable,
          documents: documents.section,
          criteria: storedCriteriaSection(this.store, rs.task.id),
          decisions: this.decisionsPrompt(rs.task.id, settings),
        }) +
        proofPrompt(this.factory, stage, () => this.store.events(rs.task.id)) +
        this.proposalBrief(rs.task.id, stage, phase.visit) +
        deliverPrompt(settings.deliver !== undefined) +
        complaintsPrompt(complaintsAsked(this.factory.ext), settings);
    const asked = await this.turn(rs, {
      kind: "stage",
      worker,
      sessionKey,
      prompt,
      context: ctx,
      meta: {
        stage: stage.name,
        scope: frame.scope,
        visit: phase.visit,
        attempt: phase.attempt,
        gate: phase.afterGate,
      },
      limits: this.pausedByPool(rs, turnLimits(settings.turn)),
      review: settings.review !== undefined,
      deliver: settings.deliver !== undefined,
      readOnly: settings.readOnly === true,
      notes: documents.notes,
    });
    const refused = { phase, stage, settings, events: asked.events };
    const reject = (reason: string): Commit | Promise<Commit> =>
      this.refuse(rs, pos, { ...refused, reason, turn: asked.turn });
    const unread = this.unreadResult(rs, pos, { ...refused, ...asked });
    if (unread !== undefined) return unread;
    const parsed = parseStageReply(asked.result.text);
    if (!parsed.ok) return reject(parsed.error);

    const reply = parsed.value;
    if (reply.status === "needs_gate") {
      const request = this.gateRequest(pos, phase, stage, reply);
      if ("refused" in request) return reject(request.refused);
      // The answer may take hours or end the task: the work so far is committed as after a stage.
      const work = await this.commitWork(rs, stage, phase.visit, ctx);
      return {
        step: "gate.opened",
        position: request.next,
        status: "waiting_gate",
        turn: asked.turn,
        events: [
          ...asked.events,
          ...work,
          newEvent("gate.opened", request.opened, ctx),
        ],
      };
    }

    if (settings.outputSchema) {
      const validate = this.validator(stage.name, settings.outputSchema);
      if (!validate(reply.outputs)) {
        return reject(
          `outputs do not match the output schema: ${this.ajv.errorsText(validate.errors, { dataVar: "outputs" })}`,
        );
      }
    }
    const judged = await this.acceptOutputs(rs, settings, reply.outputs);
    if (judged.reject !== undefined) return reject(judged.reject);
    const { outputs } = judged;
    // Proof: agent-supplied evidence is logged as ignored; a plan stage's plan must be valid.
    const proof = checkStageOutputs(this.factory, stage, outputs, phase, ctx);
    const judgedEvents = [...asked.events, ...proof.events];
    const unfit = proof.reject ?? this.unfitProposal(rs, stage, outputs);
    if (unfit !== undefined)
      return this.refuse(rs, pos, {
        ...refused,
        reason: unfit,
        events: judgedEvents,
        turn: asked.turn,
      });
    // Only an accepted result is heard: a refused one is given again, with its complaints.
    const turnEvents = [
      ...judgedEvents,
      ...this.complaints(rs, phase.visit, reply.complaints, ctx),
    ];
    if (settings.checks.length > 0) {
      const next = withPhase(pos, {
        kind: "checks",
        stage: stage.name,
        visit: phase.visit,
        attempt: phase.attempt,
        requested: phase.requested,
        index: 0,
        outputs,
      });
      return {
        step: "turn",
        position: next,
        turn: asked.turn,
        events: turnEvents,
      };
    }
    const { visit, attempt, requested } = phase;
    const events = turnEvents;
    const accepted = { stage, visit, attempt, outputs, requested, events };
    const done = checksMerged(stage)
      ? await this.checkedStep(rs, pos, accepted, workerRole(worker))
      : await this.completeStage(rs, pos, accepted);
    return { ...done, turn: asked.turn };
  }

  /**
   * What follows an accepted answer of a stage that checks a merged change: its record in the log
   * of the checked task, and the second step in the same conversation, or the end of the stage.
   */
  private async checkedStep(
    rs: RunState,
    pos: Position,
    accepted: AcceptedOutputs,
    role: string | undefined,
  ): Promise<Commit> {
    const { stage, visit, outputs, requested, events } = accepted;
    const { store } = this;
    const by = { outputs, role };
    const answered = this.check?.checkAnswered(store, rs.task.id, stage, by);
    if (answered === undefined) return this.completeStage(rs, pos, accepted);
    const also = answered.write;
    if (answered.next === undefined)
      return { ...(await this.completeStage(rs, pos, accepted)), also };
    const position = withPhase(pos, {
      kind: "turn",
      stage: stage.name,
      visit,
      attempt: 1,
      requested,
      followUp: store.putText(answered.next),
    });
    return { step: "turn", position, events, also };
  }

  /** What the worker said slowed it down, in a factory that asks for it (docs/complaints.md). */
  private complaints(
    rs: RunState,
    visit: number,
    given: readonly Complaint[] | undefined,
    ctx: EventContext,
  ): NewEvent[] {
    if (!complaintsAsked(this.factory.ext)) return [];
    const at = { taskId: rs.task.id, visit, cwd: rs.workspace.cwd };
    return complaintEvents(this.store, at, given, ctx);
  }

  /**
   * What follows a stage turn whose result is not even read: a person wrote during it, and is
   * heard first, or it changed files it may not change. Undefined when the result is to be read.
   */
  private unreadResult(
    rs: RunState,
    pos: Position,
    asked: Omit<MessageLook, "note"> & Pick<AskedTurn, "undone">,
  ): Commit | Promise<Commit> | undefined {
    const { phase, stage, settings, events, turn, undone } = asked;
    const ended = { phase, stage, settings, events, turn };
    if (undone === undefined) return this.messageTurn(rs, pos, ended);
    // A review, a delivery or a read-only stage that changed files is rejected like a failed
    // check; its changes were undone (decisions 285 to 287).
    const reason = stageUndoneReason(settings, undone);
    return (
      this.messageTurn(rs, pos, { ...ended, note: reason }) ??
      this.refuse(rs, pos, { ...ended, reason })
    );
  }

  /**
   * One more turn in the same visit when a person wrote to the stage's worker and its result is
   * not accepted yet; undefined when no message waits. It uses no attempt, and `turn` puts the
   * words in front of its prompt. A visit in which no agent took a turn (a review the risk tier
   * skipped, a delivery that keeps its words) gets none: the message waits for the worker's next.
   */
  private messageTurn(
    rs: RunState,
    pos: Position,
    look: MessageLook,
  ): Commit | undefined {
    const { phase, stage, settings, events, turn } = look;
    const taskId = rs.task.id;
    const waiting = pendingMessages(this.store, taskId, stage.worker, events);
    if (waiting.length === 0) return undefined;
    const tookTurn = () =>
      this.store
        .eventsOf(taskId, ["turn.completed"])
        .some(
          (e) =>
            e.payload.kind === "stage" &&
            e.stage === stage.name &&
            e.payload.visit === phase.visit,
        );
    if (turn === undefined && !tookTurn()) return undefined;
    const prompt = messageTurnPrompt({
      stage,
      note: look.note,
      outputSchema: settings.outputSchema,
      requestable: stage.gates.filter((g) => !phase.requested.includes(g.name)),
    });
    const commit: Commit = {
      step: "message",
      position: withPhase(pos, {
        kind: "turn",
        stage: stage.name,
        visit: phase.visit,
        attempt: phase.attempt,
        requested: phase.requested,
        followUp: this.store.putText(prompt),
      }),
      events,
    };
    if (turn) commit.turn = turn;
    return commit;
  }

  /** Why the outputs of a stage that proposes or checks are not ones the task can take; else undefined. */
  private unfitProposal(
    { task }: RunState,
    stage: Stage,
    outputs: Json,
  ): string | undefined {
    return (
      this.proposal?.proposalProblem(this.factory, stage, outputs) ??
      this.change?.changeProblem(this.store, task.id, stage, outputs) ??
      this.check?.checkProblem(this.store, task.id, stage, outputs)
    );
  }

  /** What the turn of a stage that proposes or checks is told after its own prompt; "" for any other. */
  private proposalBrief(taskId: string, stage: Stage, visit: number): string {
    return [
      this.proposal?.proposalPrompt(this.factory, stage, visit),
      this.change?.changePrompt(stage, visit),
      this.check?.checkPrompt(this.store, taskId, stage),
    ].join("");
  }

  /**
   * A stage turn's result that is refused: the same conversation is asked again (`reject`).
   * Except for a proposing stage whose worker returned no valid list after being asked again:
   * the refusal is logged, the stage ends with nothing proposed, and its gate opens for the
   * person to write the criteria (`proposal.ts`). The task neither fails nor goes on without.
   */
  private async refuse(
    rs: RunState,
    pos: Position,
    refused: Rejection,
  ): Promise<Commit> {
    const { phase, stage, reason, events, turn } = refused;
    const { visit, attempt } = phase;
    if (this.proposal?.proposalGivenUp(stage, attempt) !== true)
      return this.reject(rs, pos, refused);
    const ctx = this.stageContext(rs.task.id, pos, stage, visit);
    const done = await this.completeStage(rs, pos, {
      stage,
      visit,
      attempt,
      outputs: this.proposal.noProposal(reason),
      requested: phase.requested,
      events: [
        ...events,
        newEvent("output.rejected", { visit, attempt, reason }, ctx),
      ],
    });
    return turn === undefined ? done : { ...done, turn };
  }

  /** A turn's limits, not charged for the time the task's commands wait for the work pool. */
  private pausedByPool(rs: RunState, limits: TurnLimits): PausableLimits {
    const work = this.work;
    if (work === undefined) return limits;
    // The first call also makes the pool ready to be read, well before a limit is.
    work.waitedSince(rs.task.id, Date.now());
    return {
      ...limits,
      paused: (since) => work.waitedSince(rs.task.id, since),
    };
  }

  /** What a command of this task asks of the work pool; its measurements are kept per factory. */
  private workAsk(
    rs: RunState,
    kind: "check" | "command",
    label: string,
    weight: WorkAsk["weight"],
  ): WorkAsk {
    const factoryId = this.store.factoryId;
    return {
      kind,
      label,
      key: `${factoryId} ${label}`,
      weight,
      factoryId,
      taskId: rs.task.id,
    };
  }

  /**
   * A command stage (`x-ofs.run`): the runtime runs the command instead of asking for a turn.
   * There is nobody to ask again, so anything but a successful end fails the task — unless the
   * code maps to `retry`, when the task waits and the command runs again at the due time
   * (docs/execution.md). Returns undefined while it waits for that time.
   */
  private async stepCommand(
    rs: RunState,
    pos: Position,
    phase: CommandPhase,
  ): Promise<Commit | undefined> {
    const stage = this.leaf(phase.stage);
    const spec = runSettings(stage);
    if (spec === undefined) {
      const reason = `internal: stage ${stage.name} is in the command step without x-ofs.run`;
      return this.fail(pos, pos, reason, []);
    }
    // The task waits for the recorded due time: no step, and the run slot is given up.
    if (waitingFor(phase.retry, this.store.now()) !== undefined)
      return undefined;
    const ctx = this.stageContext(rs.task.id, pos, stage, phase.visit);
    const cwd = commandCwd(rs.workspace.cwd, spec);
    // The wait for the work pool comes before `command.started`: a runner killed while it
    // waits leaves no start without an end (the crash rule, 1194).
    const pooled = await runPooled(
      {
        gate: this.work,
        ask: this.workAsk(
          rs,
          "command",
          `stage ${stage.name}`,
          declaredWeight(stage.ext),
        ),
        visit: phase.visit,
        context: ctx,
        signal: rs.signal,
      },
      async (held) => {
        const ready = this.startCommand(rs, phase, stage, spec, ctx);
        if ("failed" in ready) return ready;
        const reading = readingGitEnv(this.commands.parent ?? process.env);
        const own = { ...reading, ...ready.env };
        const result = await runShellCommand(
          shellArgv(spec.shell, spec.command),
          {
            cwd,
            timeoutMs: spec.timeoutSeconds * 1000,
            signal: rs.signal,
            cpu: held !== undefined,
            stdoutLimit: findingsLimit(spec.findings),
            // The cleaned environment and the variables the runtime resolved for this command,
            // and nothing else: `ExecutorOptions.env` is an embedder's own extra and does not
            // reach a command stage (docs/config.md). `OFS_TASK_BASE` is the base of the
            // repository this command runs in, from the task's log, and is the runtime's own
            // last word on that name.
            env: withTaskBase(
              unitsEnv(buildCommandEnv(this.commands, own), held),
              await this.taskBase(rs, cwd),
            ),
          },
        );
        return { ready, result };
      },
      (ran) => ("failed" in ran ? undefined : ran.result),
    );
    if ("failed" in pooled.result)
      return this.fail(
        pos,
        pos,
        pooled.result.failed,
        pooled.result.events ?? [],
      );
    const { ready, result } = pooled.result;
    const { file, run, began } = ready;
    if (rs.signal.aborted) throw rs.signal.reason;
    const output = this.store.putText(result.output, { blob: true });
    const end = this.commandEnd({
      stage,
      spec,
      result,
      outputsFile: file.path,
      where: output.blob ?? "the event log",
    });
    const events = [
      ...pooled.events,
      newEvent(
        "command.ended",
        defined({
          visit: phase.visit,
          exitCode: result.exitCode,
          timedOut: result.timedOut,
          durationMs: this.store.now() - began,
          result: end.result,
          output,
          reason: end.reason,
          run,
        }),
        ctx,
      ),
      ...findingsEvents({
        kind: "command",
        name: `stage ${stage.name}`,
        visit: phase.visit,
        declared: spec.findings,
        result,
        context: ctx,
      }),
    ];
    if (end.result === "retry") {
      return this.scheduleRetry(pos, phase, {
        taskId: rs.task.id,
        stage,
        spec,
        exitCode: result.exitCode,
        startedAt: phase.retry?.firstStartedAt ?? began,
        runs: run ?? 1,
        events,
        ctx,
        note: waitingNote(file.path),
      });
    }
    if (end.reason !== undefined)
      return this.fail(pos, pos, `stage ${stage.name}: ${end.reason}`, events);
    const merged = mergedOutside(
      this.store.events(rs.task.id),
      stage.name,
      landingStages(this.graph.allStages()),
      end.outputs,
    );
    events.push(...inContext(merged, ctx));
    return this.completeStage(rs, pos, {
      stage,
      visit: phase.visit,
      attempt: 1,
      outputs: end.outputs,
      requested: [],
      events,
    });
  }

  /**
   * Everything one run of a command stage needs before it starts: the crash rule, a fresh
   * outputs file, the variables the command is given, and `command.started` in the log. Returns
   * why the stage fails instead when the crash rule holds or a reference cannot be resolved.
   */
  private startCommand(
    rs: RunState,
    phase: CommandPhase,
    stage: LeafStage,
    spec: RunSpec,
    ctx: EventContext,
  ): CommandStart | { failed: string; events?: NewEvent[] } {
    const log = this.store.events(rs.task.id);
    // A command its factory declares safe to run again (`x-ofs.run.rerun`) is: the log then
    // holds two starts and one end for that run, which says what happened (831).
    const crashed =
      spec.rerun !== true && startedWithoutEnd(log, stage.name, phase.visit);
    if (crashed) {
      return {
        failed: `stage ${stage.name} was running its command when the runtime stopped. The command may have had effects, so the runtime does not run it again by itself: \`ofs retry\` runs it again.`,
      };
    }
    const file = makeOutputsFile(
      this.store.paths,
      rs.task.id,
      stage.name,
      phase.visit,
    );
    const { scratch } = rs.workspace;
    const env = commandEnv(spec, {
      taskId: rs.task.id,
      stage: stage.name,
      branch: rs.workspace.branch ?? "",
      outputsFile: file.path,
      visitStartedAt: visitStartedAt(log, stage.name, phase.visit),
      outputs: this.store.outputs(rs.task.id),
      scratch: scratch === undefined ? undefined : openScratch(scratch),
    });
    if ("failed" in env)
      return { failed: `stage ${stage.name}: ${env.failed}` };
    // Runs of this visit, this one included; absent from the log of a stage that cannot retry.
    const run = spec.retry ? (phase.retry?.runs ?? 0) + 1 : undefined;
    const started: PayloadMap["command.started"] = defined({
      visit: phase.visit,
      shell: spec.shell,
      command: spec.command,
      cwd: spec.cwd,
      outputsFile: file.relative,
      run,
    });
    // Written on its own before the command starts: a log with no `command.ended` after it says
    // the runtime died while the command ran (docs/execution.md).
    this.store.append(rs.task.id, [newEvent("command.started", started)], ctx);
    return { file, env: env.env, run, began: this.store.now() };
  }

  /**
   * A run that ended with a code mapped to `retry`: the task waits until the due time, or the
   * limit that ends the waiting is reached and the stage fails. The due time goes into the log,
   * so a process that starts in the middle of the wait resumes at it.
   */
  private scheduleRetry(
    pos: Position,
    phase: CommandPhase,
    ask: RetryCommit,
  ): Commit {
    const { stage, spec, exitCode, startedAt, runs, events, ctx } = ask;
    const retry = spec.retry;
    if (retry === undefined) {
      const reason = `internal: stage ${stage.name} maps an exit code to retry without x-ofs.run.retry`;
      return this.fail(pos, pos, reason, events);
    }
    const now = this.store.now();
    const line = ask.note;
    const decision = retryDecision({
      spec: retry,
      runs,
      firstStartedAt: startedAt,
      now,
      exitCode,
      line,
      unchangedSince: unchangedSince(this.store, ask.taskId, {
        runs,
        line,
        now,
      }),
    });
    if ("failed" in decision) {
      return this.fail(
        pos,
        pos,
        `stage ${stage.name} ${decision.failed}`,
        events,
      );
    }
    const { dueAt } = decision.wait;
    events.push(
      newEvent(
        "command.retry_scheduled",
        defined({
          visit: phase.visit,
          run: runs,
          exitCode,
          intervalSeconds: retryInterval(retry, runs),
          dueAt: new Date(dueAt).toISOString(),
          firstStartedAt: new Date(startedAt).toISOString(),
          maxRuns: retry.maxRuns,
          timeoutSeconds: retry.timeoutSeconds,
          unchangedSeconds: retry.unchangedSeconds,
          note: line,
        }),
        ctx,
      ),
    );
    return {
      step: "command.retry_scheduled",
      position: withPhase(pos, {
        ...phase,
        retry: { runs, firstStartedAt: startedAt, dueAt },
      }),
      status: "waiting_retry",
      events,
    };
  }

  /**
   * How one run of a command stage ended: its exit code read through `x-ofs.run.exitCodes`, and
   * for a successful one the outputs file, which must be one JSON object that matches the
   * stage's `x-ofs.outputSchema`.
   */
  private commandEnd(ask: CommandEndAsk): CommandEnd {
    const { stage, spec, result, outputsFile, where } = ask;
    const code = `exit code ${result.exitCode ?? "none"}`;
    if (result.timedOut) {
      return {
        result: "timeout",
        outputs: {},
        reason: `the command was killed after ${spec.timeoutSeconds}s, the limit x-ofs.run.timeoutSeconds sets for this stage (${code}); its output is in ${where}`,
      };
    }
    if (result.exitCode === null) {
      return {
        result: "not-started",
        outputs: {},
        reason: `the command could not be run with ${spec.shell} (${code}); the message is in ${where}`,
      };
    }
    const mapped = exitResult(spec, result.exitCode);
    // A code mapped to `retry` asks for another run: no outputs (the file of this run is
    // discarded) and no failure. `scheduleRetry` decides whether the task waits.
    if (mapped === "retry") return { result: "retry", outputs: {} };
    if (mapped === "fail") {
      const how = exitCodeMapping(spec, result.exitCode);
      return {
        result: exitCodeListed(spec, result.exitCode) ? "fail" : "unlisted",
        outputs: {},
        reason: `the command ended with ${code}, ${how}${lastWords(result.output)}; its output is in ${where}`,
      };
    }
    const outputs = readOutputsFile(outputsFile);
    if ("failed" in outputs) {
      return {
        result: "bad-outputs",
        outputs: {},
        reason: `the command ended with ${code}, but ${outputs.failed}; its output is in ${where}`,
      };
    }
    const settings = this.settings(stage);
    if (settings.outputSchema) {
      const validate = this.validator(stage.name, settings.outputSchema);
      if (!validate(outputs.outputs)) {
        const errors = this.ajv.errorsText(validate.errors, {
          dataVar: "outputs",
        });
        return {
          result: "bad-outputs",
          outputs: {},
          reason: `the command ended with ${code}, but its outputs file does not match the output schema: ${errors}; its output is in ${where}`,
        };
      }
    }
    return { result: "success", outputs: outputs.outputs };
  }

  /**
   * A gate the agent asked for in a stage turn: the gate is opened and the task waits at it, or the
   * request is refused (a gate the stage does not declare, one already answered in this visit, or
   * the proof plan's gate).
   */
  private gateRequest(
    pos: Position,
    phase: TurnPhase,
    stage: LeafStage,
    reply: GateAsked,
  ): GateRequest {
    const declared = stage.gates.find((g) => g.name === reply.gate);
    if (!declared) {
      const names = stage.gates.map((g) => g.name);
      return {
        refused: `gate ${reply.gate} is not declared on stage ${stage.name}${names.length ? ` (declared: ${names.join(", ")})` : " (it declares none)"}`,
      };
    }
    if (phase.requested.includes(declared.name))
      return {
        refused: `gate ${declared.name} was already asked and answered in this visit`,
      };
    const planGate =
      refuseGateRequest(stage, declared.name) ??
      this.proposal?.refuseProposalGate(stage, declared.name) ??
      this.change?.refuseChangeGate(stage, declared.name);
    if (planGate !== undefined) return { refused: planGate };
    const gateId = this.store.newGateId();
    const gs = gateSettings(stage, declared);
    const opened: PayloadMap["gate.opened"] = {
      gateId,
      gate: declared.name,
      mode: "requested",
      // Who answers is asked the agent's own question; the declared prompt told the agent when to
      // ask. Nothing is presented beside it: the stage has no outputs yet.
      prompt: reply.question,
      expectedOutputs: declared.outputs,
      presented: "",
      question: reply.question,
      targets: this.targets,
    };
    if (gs.answers) opened.answers = gs.answers;
    if (gs.personOnly) opened.answeredBy = "person";
    const next = withPhase(pos, {
      kind: "wait",
      gateId,
      stage: stage.name,
      gate: declared.name,
      visit: phase.visit,
      mode: "requested",
      attempt: phase.attempt,
      index: -1,
      requested: [...phase.requested, declared.name],
      skip: [],
    });
    return { opened, next };
  }

  /** A rejected result or failed check: ask the same conversation again, or fail when out of attempts. */
  private reject(rs: RunState, pos: Position, rejection: Rejection): Commit {
    const { phase, stage, settings, reason, details, events, turn } = rejection;
    const ctx = this.stageContext(rs.task.id, pos, stage, phase.visit);
    const all = [
      ...events,
      newEvent(
        "output.rejected",
        { visit: phase.visit, attempt: phase.attempt, reason },
        ctx,
      ),
    ];
    const retryInput: Parameters<typeof retryPrompt>[0] = {
      stage,
      reason,
      attempt: phase.attempt + 1,
      maxAttempts: settings.maxAttempts,
      outputSchema: settings.outputSchema,
      requestable: stage.gates.filter((g) => !phase.requested.includes(g.name)),
    };
    if (details !== undefined) retryInput.details = details;
    const next = withPhase(pos, {
      kind: "turn",
      stage: stage.name,
      visit: phase.visit,
      attempt: phase.attempt + 1,
      requested: phase.requested,
      followUp: this.store.putText(retryPrompt(retryInput)),
    });
    if (phase.attempt > settings.maxAttempts) {
      // `x-ofs.maxAttempts` counts re-asks (decision 16), so a visit gets maxAttempts + 1 turns.
      // The message says both numbers in their own words: "3 attempts (maxAttempts 2)" alone reads
      // as if the stage had run one attempt more than its limit, which it has not.
      const allowed = settings.maxAttempts + 1;
      const limit = `x-ofs.maxAttempts ${settings.maxAttempts} counts re-asks, so ${allowed} attempt${allowed === 1 ? "" : "s"} at most`;
      return this.fail(
        pos,
        next,
        `stage ${stage.name} gave up after ${phase.attempt} attempts (${limit}): ${reason}`,
        all,
        turn,
      );
    }
    const commit: Commit = {
      step: "output.rejected",
      position: next,
      events: all,
    };
    if (turn) commit.turn = turn;
    return commit;
  }

  /**
   * The gate at a visit limit when a delivery's return would pass it: the person sees why the
   * delivery sent the task back, and nobody may accept the work (docs/delivery.md).
   */
  private returnGate(
    rs: RunState,
    pos: Position,
    pending: PendingLimitEdge,
    repair: TextRef | undefined,
    before: NewEvent[],
  ): Commit {
    const visit = this.store.visitCount(rs.task.id, pending.from);
    const reported = repair === undefined ? "" : this.store.readText(repair);
    return this.heldAtLimit(pos, pending, {
      at: { stage: pending.from, visit, repair },
      presented: reportedEnd(reported),
      before,
    });
  }

  /** A reporter cannot repair a failed check. Re-enter a completed sibling through enter,
   * so its visit is counted and its normal checks, reviews and gates still apply. */
  private rework(
    rs: RunState,
    pos: Position,
    failure: Rejection,
    target: string,
  ): Commit {
    const { phase, stage, reason, details, events } = failure;
    const frame = top(pos);
    const context = this.stageContext(rs.task.id, pos, stage, phase.visit);
    const rejected: PayloadMap["output.rejected"] = {
      visit: phase.visit,
      attempt: phase.attempt,
      reason: `${reason}. Delivery blocked. Rework requested from ${target}.`,
    };
    const all = [...events, newEvent("output.rejected", rejected, context)];
    if (
      !Object.hasOwn(frame.results, target) ||
      !Object.hasOwn(this.graph.scope(frame.scope).stages, target)
    )
      return this.fail(
        pos,
        pos,
        `${reason}. No completed sibling stage ${target} for rework.`,
        all,
      );
    const plan = planEntry(
      this.entryAsk(rs.task.id, this.graph.stage(target)),
      { moved: failure.moved === true },
    );
    rejected.rework = { to: target };
    if (plan.startsRound) rejected.rework.targetMoved = true;
    const repair = this.store.putText(
      `Delivery at ${stage.name} failed. Repair the change and submit it for review again.\n${reason}\nCheck output (untrusted):\n${details ?? ""}`,
    );
    if (plan.held)
      return this.returnGate(
        rs,
        pos,
        {
          from: stage.name,
          to: target,
          ...plan.held,
          options: [],
          sentBack: failure.sentBack ?? { reason },
        },
        repair,
        all,
      );
    return {
      step: "output.rejected",
      position: withPhase(pos, { kind: "enter", stage: target, repair }),
      events: all,
    };
  }

  /** Delivery checks with a repair route are for one clean candidate. Re-read the
   * workspace even on resume. The original stage start lives outside the worktree; so does the
   * merge a target sync made in this visit (`deliveryHead`), which is then the candidate. */
  private async deliveryCandidate(
    rs: RunState,
    phase: ChecksPhase,
  ): Promise<string | undefined> {
    const expected = deliveryHead(this.store.events(rs.task.id), phase);
    if (expected === undefined) return undefined;
    const { provider, workspace } = this.turnGuard(rs);
    const trees = await provider.snapshot?.(workspace);
    if (trees?.length !== 1) return undefined;
    const tree = trees[0];
    return tree?.head === expected && tree.tree === undefined
      ? tree.head
      : undefined;
  }

  /**
   * `x-ofs.deliver.sync` (docs/delivery.md): bring the clean commit `head` up to date with its
   * pull request's target (or with `base`, which the last look names), and send the work where
   * `syncRoute` says. A merge is a step of its own, committed with its event before the branch is
   * moved to the merge it names (`advanceToMerge`), so the checks run on that commit. The last
   * look before the push (`recheck`) goes on to the push when the target is in place or could not
   * be read, with the events it returns.
   */
  private async syncStep(
    rs: RunState,
    pos: Position,
    sync: {
      phase: ChecksPhase;
      head: string;
      before: NewEvent[];
      recheck: boolean;
      base?: string;
    },
  ): Promise<Commit | { events: NewEvent[] }> {
    const { phase } = sync;
    const stage = this.leaf(phase.stage);
    const settings = this.settings(stage);
    const spec = settings.deliver;
    if (spec?.rework === undefined) return { events: [] };
    const events = this.store.events(rs.task.id);
    const result = await syncTarget({
      paths: this.store.paths,
      taskId: rs.task.id,
      visit: phase.visit,
      attempt: phase.attempt,
      spec,
      events,
      logOf: (taskId) => this.store.events(taskId),
      head: sync.head,
      recheck: sync.recheck,
      base: sync.base,
      signal: rs.signal,
      commands: this.commands,
      identities: this.identities,
    });
    if (rs.signal.aborted) throw rs.signal.reason;
    const earlier = attemptSyncs(events, phase);
    const payload = capped(result.payload, earlier);
    const route = syncRoute(payload, earlier);
    const ctx = this.stageContext(rs.task.id, pos, stage, phase.visit);
    const noticed = inContext(result.noticed, ctx);
    if (route.to === "on") return { events: noticed };
    const event = newEvent("deliver.synced", payload, ctx);
    if (route.to === "record") return { events: [...noticed, event] };
    const step = [...sync.before, ...noticed, event];
    if (route.to === "checks")
      return {
        step: "deliver.synced",
        position: withPhase(pos, { ...phase, index: 0 }),
        events: step,
      };
    const failure = { phase, stage, settings, reason: "", events: step };
    if (route.to === "reject")
      return this.reject(rs, pos, { ...failure, reason: route.reason });
    const commits = this.workspaces.commit !== undefined;
    const repair = syncRepair(
      result,
      commits && this.defaults().commit !== "off",
    );
    return this.rework(rs, pos, { ...failure, ...repair }, spec.rework);
  }

  /**
   * Moves the branch to the newest merge of the visit the log names, when it is at its parent. A
   * merge that would overwrite files git does not track there goes through `rework` instead.
   */
  private async advanceSync(
    rs: RunState,
    pos: Position,
    phase: ChecksPhase,
  ): Promise<Commit | undefined> {
    const events = this.store.events(rs.task.id);
    const merge = newestMerge(events, phase);
    const stage = this.leaf(phase.stage);
    const settings = this.settings(stage);
    const spec = settings.deliver;
    if (merge === undefined || spec?.rework === undefined || phase.index !== 0)
      return undefined;
    const moved = await advanceToMerge({
      paths: this.store.paths,
      taskId: rs.task.id,
      spec,
      events,
      commands: this.commands,
      identities: this.identities,
      signal: rs.signal,
      locks: rs.locks,
      ...merge,
    });
    if (rs.signal.aborted) throw rs.signal.reason;
    const failure = { phase, stage, settings, reason: "", events: [] };
    if (moved.failed !== undefined)
      return this.reject(rs, pos, {
        ...failure,
        reason: `the branch could not be moved to the runtime's merge, so the checks do not run: ${moved.failed}`,
      });
    if (moved.blocked === undefined) return undefined;
    const repair = inTheWayRepair(moved.blocked);
    return this.rework(rs, pos, { ...failure, ...repair }, spec.rework);
  }

  /**
   * The last look at the target of a stage that syncs, as the hook the delivery calls just before
   * the push, on the base it publishes against (`fresh.ts`): after the checks, the evidence and
   * the documents, so a target that moved while any of them ran is merged and checked again
   * rather than pushed against (decision 413). The events of a look that lets the delivery go
   * on are kept in `look.events`; a look that sends the work elsewhere holds the push back and
   * leaves the step to commit instead in `look.held`.
   */
  private lastLook(
    rs: RunState,
    pos: Position,
    accepted: AcceptedOutputs,
    before: NewEvent[],
  ): LastLook {
    const { stage, visit, attempt, requested, outputs } = accepted;
    const look: LastLook = { events: [] };
    if (!lastLookDue(this.settings(this.leaf(stage.name)).deliver)) return look;
    const phase: ChecksPhase = {
      kind: "checks",
      stage: stage.name,
      visit,
      attempt,
      requested,
      index: 0,
      outputs,
    };
    look.hook = async ({ base, commit: head }) => {
      const sync = { phase, head, recheck: true, base, before };
      const routed = await this.syncStep(rs, pos, sync);
      if ("step" in routed) {
        look.held = routed;
        return { events: [], problem: TARGET_MOVED };
      }
      look.events = routed.events;
      return { events: look.events };
    };
    return look;
  }

  /**
   * Before a check of a stage with delivery rework: the branch moved to a merge the log names,
   * the clean candidate the check runs on, then the target sync when it is due. A step to commit
   * instead when one of them sends the work elsewhere (the sync's own step, a conflict's rework,
   * or a candidate that is not the expected commit). The sync runs only on a clean candidate: a
   * worktree with a change or an unexpected commit is refused as before, and nothing touches it.
   */
  private async deliveryReady(
    rs: RunState,
    pos: Position,
    phase: ChecksPhase,
  ): Promise<Commit | { candidate?: string }> {
    const stage = this.leaf(phase.stage);
    const settings = this.settings(stage);
    const target = settings.deliver?.rework;
    if (target === undefined) return {};
    const blocked = await this.advanceSync(rs, pos, phase);
    if (blocked) return blocked;
    const candidate = await this.deliveryCandidate(rs, phase);
    const events = this.store.events(rs.task.id);
    if (candidate && syncDue(settings.deliver, phase, events)) {
      const sync = { phase, head: candidate, before: [], recheck: false };
      const synced = await this.syncStep(rs, pos, sync);
      if ("step" in synced) return synced;
    }
    if (candidate) return { candidate };
    return this.rework(
      rs,
      pos,
      {
        phase,
        stage,
        settings,
        reason:
          "Delivery requires the clean commit recorded at stage start. Check did not run.",
        events: [],
      },
      target,
    );
  }

  private async stepChecks(
    rs: RunState,
    pos: Position,
    phase: ChecksPhase,
  ): Promise<Commit> {
    const stage = this.leaf(phase.stage);
    const settings = this.settings(stage);
    const look = { phase, stage, settings };
    // Before a check runs on work a person's message may change.
    const again = this.messageTurn(rs, pos, { ...look, events: [] });
    if (again !== undefined) return again;
    const check = settings.checks[phase.index];
    if (!check)
      return this.completeStage(rs, pos, {
        stage,
        visit: phase.visit,
        attempt: phase.attempt,
        outputs: phase.outputs,
        requested: phase.requested,
        events: [],
      });
    const target = settings.deliver?.rework;
    const ready = await this.deliveryReady(rs, pos, phase);
    if ("step" in ready) return ready;
    const { candidate } = ready;
    const checkContext = this.stageContext(rs.task.id, pos, stage, phase.visit);
    // The commit the check says something of: none beside changes that are in no commit.
    const checkedCommit =
      settings.deliver === undefined
        ? undefined
        : (candidate ?? (await this.cleanHead(rs)));
    const counted = this.checkedAlready(rs, phase, checkedCommit);
    if (counted !== undefined)
      return this.afterCheck(rs, pos, phase, [
        newEvent(
          "check.ran",
          { ...counted, attempt: phase.attempt },
          checkContext,
        ),
      ]);
    const env = await this.commandEnv(rs, stage);
    // The check waits for its units of the machine's work pool before its clock starts.
    const pooled = await runPooled(
      {
        gate: this.work,
        ask: this.workAsk(
          rs,
          "check",
          `check ${check.name}`,
          declaredWeight(stage.ext, phase.index),
        ),
        visit: phase.visit,
        context: checkContext,
        signal: rs.signal,
      },
      (held) =>
        (this.options.runCommand ?? runCommand)(check.run, {
          cwd: rs.workspace.cwd,
          timeoutMs: check.timeoutSeconds * 1000,
          env: unitsEnv(env, held),
          signal: rs.signal,
          cpu: held !== undefined,
          stdoutLimit: findingsLimit(check.findings),
        }),
      (result) => result,
    );
    const { result: run, startedAt: started } = pooled;
    const changed =
      candidate !== undefined &&
      candidate !== (await this.deliveryCandidate(rs, phase));
    if (rs.signal.aborted) throw rs.signal.reason;
    const passed = run.exitCode === 0 && !run.timedOut && !changed;
    const ran = newEvent(
      "check.ran",
      defined({
        checkedCommit,
        visit: phase.visit,
        attempt: phase.attempt,
        name: check.name,
        command: check.run,
        passed,
        exitCode: run.exitCode,
        timedOut: run.timedOut,
        durationMs: Date.now() - started,
        output: this.store.putText(
          changed
            ? run.output + "\nDelivery candidate changed during verification."
            : run.output,
          { blob: true },
        ),
      }),
      checkContext,
    );
    const found = findingsEvents({
      kind: "check",
      name: `check ${check.name}`,
      visit: phase.visit,
      declared: check.findings,
      result: run,
      context: checkContext,
    });
    const ranEvents = [...pooled.events, ran, ...found];
    if (!passed) {
      const why = checkFailure(run, changed, check.timeoutSeconds);
      const reason = `check ${check.name} failed: \`${check.run}\` ${why}`;
      const rejection = {
        phase,
        stage,
        settings,
        reason,
        details: checkDetails(run, found),
        events: ranEvents,
      };
      return target === undefined
        ? this.reject(rs, pos, rejection)
        : this.rework(rs, pos, rejection, target);
    }
    return this.afterCheck(rs, pos, phase, ranEvents);
  }

  /**
   * The pass a check of a delivering stage already has on the commit the worktree is cleanly at,
   * when only the delivery after it failed (`check-again.ts`). Undefined: the check is run.
   */
  private checkedAlready(
    rs: RunState,
    phase: ChecksPhase,
    head: string | undefined,
  ): PayloadMap["check.ran"] | undefined {
    const { stage, visit, index } = phase;
    const { checks, deliver } = this.settings(this.leaf(stage));
    const check = checks[index];
    // One that declares findings records them with each run, so it is run.
    if (deliver === undefined || check === undefined || check.findings)
      return undefined;
    const { name, run: command } = check;
    const at = { stage, visit, name, command };
    const ran = passedBefore(this.store.events(rs.task.id), at);
    if (ran === undefined || ran.payload.checkedCommit !== head)
      return undefined;
    const before = ran.payload.passedBefore ?? ran.id;
    return { ...ran.payload, durationMs: 0, passedBefore: before };
  }

  /** The commit of the task's one worktree, when nothing in it is uncommitted. */
  private async cleanHead(rs: RunState): Promise<string | undefined> {
    const { provider, workspace } = this.turnGuard(rs);
    const trees = await provider.snapshot?.(workspace);
    const tree = trees?.length === 1 ? trees[0] : undefined;
    return tree?.tree === undefined ? (tree?.head ?? undefined) : undefined;
  }

  /** After a check that passed: the next one, or the end of the stage. */
  private async afterCheck(
    rs: RunState,
    pos: Position,
    phase: ChecksPhase,
    ranEvents: NewEvent[],
  ): Promise<Commit> {
    const stage = this.leaf(phase.stage);
    const settings = this.settings(stage);
    if (phase.index + 1 < settings.checks.length) {
      return {
        step: "check",
        position: withPhase(pos, { ...phase, index: phase.index + 1 }),
        events: ranEvents,
      };
    }
    // Written while the last check ran: the last look before the result is accepted.
    const last = { phase, stage, settings, events: ranEvents };
    const written = this.messageTurn(rs, pos, last);
    if (written !== undefined) return written;
    return this.completeStage(rs, pos, {
      stage,
      visit: phase.visit,
      attempt: phase.attempt,
      outputs: phase.outputs,
      requested: phase.requested,
      events: ranEvents,
    });
  }

  private async completeStage(
    rs: RunState,
    pos: Position,
    accepted: AcceptedOutputs,
  ): Promise<Commit> {
    const { stage, visit, attempt, outputs, requested, events } = accepted;
    const ctx = this.stageContext(rs.task.id, pos, stage, visit);
    const committed = await this.commitWork(rs, stage, visit, ctx);
    const evidence = await this.evidenceOf(rs, stage, { visit, attempt }, ctx);
    if (evidence.fatal !== undefined)
      return this.fail(pos, pos, evidence.fatal, [...events, ...committed]);
    if (evidence.failed !== undefined) {
      const leaf = this.leaf(stage.name);
      const phase = { stage: stage.name, visit, attempt, requested };
      const all = [...events, ...committed, ...evidence.events];
      return this.reject(rs, pos, {
        phase,
        stage: leaf,
        settings: this.settings(leaf),
        reason: evidence.failed.reason,
        details: evidence.failed.details,
        events: all,
      });
    }
    // Documents: the files the stage declared in `x-ofs.documents`, attached with its commit.
    // Never `failed` for a command stage, which has no attempt to send back (1026).
    const documents = collectStageDocuments({
      store: this.store,
      taskId: rs.task.id,
      stage,
      visit,
      cwd: rs.workspace.cwd,
      context: ctx,
    });
    if (documents.failed !== undefined) {
      const leaf = this.leaf(stage.name);
      return this.reject(rs, pos, {
        phase: { stage: stage.name, visit, attempt, requested },
        stage: leaf,
        settings: this.settings(leaf),
        reason: documents.failed,
        events: [
          ...events,
          ...committed,
          ...evidence.events,
          ...documents.events,
        ],
      });
    }
    // The last look at a synced target, taken by the delivery just before the push: a target that
    // moved while the checks, the evidence or the documents ran is merged and checked again.
    const look = this.lastLook(rs, pos, accepted, [...events, ...committed]);
    // Delivery, last of the step: the push and the pull request reach a remote, so everything
    // that can still reject the attempt has happened by now (docs/delivery.md).
    const delivered = await this.deliver(
      rs,
      stage,
      {
        visit,
        attempt,
        outputs,
        pending: [
          ...events,
          ...committed,
          ...evidence.events,
          ...documents.events,
        ],
        beforePush: look.hook,
      },
      ctx,
    );
    // Nothing was pushed: the look sent the work elsewhere, and its step replaces the delivery's.
    if (look.held !== undefined) return look.held;
    if (delivered.failed !== undefined) {
      const leaf = this.leaf(stage.name);
      const { reason, lasts } = delivered.failed;
      const all = [
        ...events,
        ...committed,
        ...evidence.events,
        ...documents.events,
        ...look.events,
        ...delivered.events,
      ];
      const at = { stage: stage.name, visit, attempt, requested };
      // The work is finished and only its way out is barred: `ofs retry` goes on from here, with
      // these outputs and no new turn (docs/delivery.md, "What is tried again").
      if (lasts)
        return this.fail(
          pos,
          withPhase(pos, { kind: "checks", ...at, index: 0, outputs }),
          `${reason}. A new try cannot change this, so it was not tried again. When it is mended, ofs retry ${rs.task.id} goes on with the finished work`,
          all,
        );
      return this.reject(rs, pos, {
        phase: at,
        stage: leaf,
        settings: this.settings(leaf),
        reason,
        events: all,
      });
    }
    // What the stage ends with: its turn's words, and what the runtime adds: the pull request a
    // delivery opened or updated, or that there was nothing to deliver (docs/delivery.md).
    const ended = deliveredOutputs(outputs, delivered);
    // The posting of a review stage's result, after the outputs were accepted and nothing can
    // reject the attempt any more: a posting that fails is recorded and the task goes on
    // (docs/review.md).
    const posted = await this.postReview(rs, stage, { visit, outputs }, ctx);
    const next = clone(pos);
    top(next).results[stage.name] = { visit, outputs: ended };
    next.phase = this.normalizeGates(stage, {
      kind: "gates",
      stage: stage.name,
      visit,
      index: 0,
      skip: [
        ...requested,
        ...(this.change?.gateNotNeeded(stage, outputs) ?? []),
      ],
      attempt: 1,
    });
    return {
      step: "stage.ended",
      position: next,
      events: [
        ...events,
        newEvent(
          "output.accepted",
          this.settings(stage).decisions
            ? { visit, attempt, outputs: ended, decisions: true }
            : { visit, attempt, outputs: ended },
          ctx,
        ),
        ...committed,
        ...evidence.events,
        ...documents.events,
        ...look.events,
        ...delivered.events,
        ...posted,
        ...planRecorded(this.factory, stage, visit, ended, ctx),
        ...this.proposed(rs.task.id, stage, visit, ended, ctx),
        newEvent(
          "stage.ended",
          { visit, headCommit: await this.head(rs) },
          ctx,
        ),
      ],
    };
  }

  /**
   * What the committed work of a stage is held to before the stage ends: the limits of a task that
   * came from a proposal (docs/improve.md), then the proof of an evidence stage.
   */
  private async evidenceOf(
    rs: RunState,
    stage: Stage,
    { visit, attempt }: { visit: number; attempt: number },
    context: EventContext,
  ): ReturnType<typeof stageEvidence> {
    const { task, workspace } = rs;
    const reason = this.isHeldToLimits(task.id, stage)
      ? await this.options.changeLimits?.(this.store.events(task.id), workspace)
      : undefined;
    if (reason !== undefined)
      return { events: [], failed: { reason, details: "" } };
    return stageEvidence({
      factory: this.factory,
      store: this.store,
      taskId: task.id,
      stage,
      visit,
      attempt,
      workspace,
      commands: this.commands,
      env: this.ownEnv(rs, stage),
      context,
    });
  }

  /** Whether the task came from a proposal and the stage is one whose agent can change files. */
  private isHeldToLimits(taskId: string, stage: Stage): boolean {
    if (stage.kind !== "leaf" || runSettings(stage) !== undefined) return false;
    const from = this.store.eventsOf(taskId, ["task.from_proposal"]);
    if (from.length === 0) return false;
    const { readOnly, review } = this.settings(stage);
    return readOnly !== true && review === undefined;
  }

  /** What a proposing stage proposed: criteria, naming its worker's role, or an improvement. */
  private proposed(
    taskId: string,
    stage: Stage,
    visit: number,
    outputs: Json,
    ctx: EventContext,
  ): NewEvent[] {
    const change = this.change?.changeRecorded(stage, visit, outputs, ctx);
    if (change !== undefined && change.length > 0) return change;
    if (this.proposal === undefined || stage.kind !== "leaf") return [];
    const role = workerRole(this.worker(stage.worker, taskId));
    const at = { store: this.store, taskId, visit, role };
    return this.proposal.proposalRecorded(
      at,
      this.factory,
      stage,
      outputs,
      ctx,
    );
  }

  /** Skips gates answered in this visit or only for an agent to ask for; past the last, the edges. */
  private normalizeGates(stage: Stage, phase: GatesPhase): Phase {
    let index = phase.index;
    for (const gate of stage.gates.slice(index)) {
      if (!phase.skip.includes(gate.name) && !onlyOnRequest(gate)) break;
      index += 1;
    }
    if (index >= stage.gates.length)
      return { kind: "edges", from: stage.name, attempt: 1 };
    return { ...phase, index };
  }

  private async stepGates(
    rs: RunState,
    pos: Position,
    phase: GatesPhase,
  ): Promise<Commit> {
    const stage = this.graph.stage(phase.stage);
    const gate = stage.gates[phase.index];
    if (!gate)
      return {
        step: "gates",
        position: withPhase(pos, {
          kind: "edges",
          from: stage.name,
          attempt: 1,
        }),
        events: [],
      };
    const gs = gateSettings(stage, gate);
    const condition = gateCondition(gate);
    const frame = top(pos);
    const ctx = this.scopeContext(pos, stage.name);
    const events: NewEvent[] = [];
    let turn: NewTurn | undefined;
    let evaluated: PayloadMap["gate.evaluated"];

    if (gs.openIf) {
      const run = await (this.options.runCommand ?? runCommand)(gs.openIf.run, {
        cwd: rs.workspace.cwd,
        timeoutMs: gs.openIf.timeoutSeconds * 1000,
        env: await this.commandEnv(rs, stage),
        signal: rs.signal,
      });
      if (rs.signal.aborted) throw rs.signal.reason;
      evaluated = {
        gate: gate.name,
        open: run.exitCode === 0,
        how: "openIf",
        command: gs.openIf.run,
        exitCode: run.exitCode,
      };
    } else if (condition === undefined) {
      evaluated = { gate: gate.name, open: true, how: "unconditional" };
    } else {
      const worker = this.worker(frame.worker, rs.task.id);
      const promptInput: Parameters<typeof gateDecisionPrompt>[0] = {
        request: rs.task.request,
        stage,
        gate,
        condition,
        stack: pos.stack,
      };
      if (phase.followUp !== undefined)
        promptInput.retry = this.store.readText(phase.followUp);
      const asked = await this.turn(rs, {
        kind: "gate",
        worker,
        sessionKey: this.workerKey(rs.task.id, worker.id),
        prompt: gateDecisionPrompt(promptInput),
        context: ctx,
        meta: {
          stage: stage.name,
          scope: frame.scope,
          visit: phase.visit,
          attempt: phase.attempt,
          gate: gate.name,
        },
        // A gate decision belongs to no stage either (docs/harness.md).
        limits: turnLimits(this.defaults().turn),
      });
      turn = asked.turn;
      events.push(...asked.events);
      const parsed = unlessUndone(asked.undone, () =>
        parseGateReply(asked.result.text),
      );
      if (!parsed.ok) {
        events.push(
          newEvent(
            "gate.rejected",
            { gate: gate.name, attempt: phase.attempt, reason: parsed.error },
            ctx,
          ),
        );
        const next = withPhase(pos, {
          ...phase,
          attempt: phase.attempt + 1,
          followUp: this.store.putText(
            `Your previous answer was not accepted: ${parsed.error}.`,
          ),
        });
        if (phase.attempt > this.settings(stage).maxAttempts) {
          return this.fail(
            pos,
            next,
            `no valid decision for gate ${gate.name} of stage ${stage.name} (asked ${phase.attempt} times): ${parsed.error}`,
            events,
            turn,
          );
        }
        return { step: "gate.rejected", position: next, events, turn };
      }
      evaluated = defined({
        gate: gate.name,
        open: parsed.value.open,
        how: "model" as const,
        reason: parsed.value.reason,
      });
    }
    const withTurn = (c: Commit): Commit => (turn ? { ...c, turn } : c);

    if (!evaluated.open) {
      events.push(newEvent("gate.evaluated", evaluated, ctx));
      const nextPhase = this.normalizeGates(stage, {
        kind: "gates",
        stage: stage.name,
        visit: phase.visit,
        index: phase.index + 1,
        skip: phase.skip,
        attempt: 1,
      });
      return withTurn({
        step: "gate.evaluated",
        position: withPhase(pos, nextPhase),
        events,
      });
    }

    const open = await this.openGate(rs, pos, phase, gate, evaluated);
    return withTurn({ ...open, events: [...events, ...open.events] });
  }

  /** Opens a gate whose stage is done, with what its policy would have done when it has one. */
  private async openGate(
    rs: RunState,
    pos: Position,
    phase: GatesPhase,
    gate: Gate,
    evaluated: PayloadMap["gate.evaluated"],
  ): Promise<Commit> {
    const ctx = this.scopeContext(pos, phase.stage);
    const opened = this.completionGate(rs, top(pos), phase, gate);
    const gateId = opened.gateId;
    // The gate opens whatever the policy says (docs/autonomy.md).
    const assessed = await assessOpening({
      factory: this.factory,
      store: this.store,
      driver: this.driver,
      mayAsk: (judge) =>
        assertMayRun(this.roles.unattendedOf(rs.task.id), judge),
      workspace: rs.workspace,
      task: rs.task,
      gate,
      gateId,
      visit: phase.visit,
      context: ctx,
      harnessType: this.options.defaultHarnessType,
      limits: turnLimits(this.defaults().turn),
      signal: rs.signal,
    });
    const events = assessed
      ? [
          newEvent("gate.evaluated", { ...evaluated, how: "autonomy" }, ctx),
          assessed,
        ]
      : [newEvent("gate.evaluated", evaluated, ctx)];
    events.push(newEvent("gate.opened", opened, ctx));
    // In the same commit, so a gate that an earlier approval answers is never seen waiting.
    const stage = this.graph.stage(phase.stage);
    const answer = approvalAnswer(this.runTo(rs.task.id), stage, gate, opened);
    if (answer) events.push(newEvent("gate.answered", answer, ctx));
    const next = withPhase(pos, {
      kind: "wait",
      gateId,
      stage: phase.stage,
      gate: gate.name,
      visit: phase.visit,
      mode: "completion",
      attempt: 1,
      index: phase.index,
      requested: [],
      skip: phase.skip,
    });
    return {
      step: "gate.opened",
      position: next,
      status: answer ? "running" : "waiting_gate",
      events,
    };
  }

  /** The `gate.opened` payload of a gate that opens when its stage completed. */
  private completionGate(
    rs: RunState,
    frame: Frame,
    phase: GatesPhase,
    gate: Gate,
  ): PayloadMap["gate.opened"] {
    const stage = this.graph.stage(phase.stage);
    const opened: PayloadMap["gate.opened"] = {
      gateId: this.store.newGateId(),
      gate: gate.name,
      mode: "completion",
      // Proof: the plan gate shows the whole plan, every command included. A task's open
      // decisions stand under the question of every gate a finished stage opens.
      prompt: this.withOpenDecisions(
        rs.task.id,
        planGatePrompt(this.factory, stage, gate, phase.visit, () =>
          this.store.events(rs.task.id),
        ) ??
          this.proposal?.proposalGatePrompt(
            this.store,
            rs.task.id,
            stage,
            gate,
          ) ??
          this.change?.changeGatePrompt(this.store, rs.task.id, stage, gate) ??
          gate.prompt,
      ),
      expectedOutputs: gate.outputs,
      presented: JSON.stringify(
        frame.results[stage.name]?.outputs ?? null,
        null,
        2,
      ),
      targets: this.targets,
    };
    const { answers, personOnly } = gateSettings(stage, gate);
    if (answers) opened.answers = answers;
    if (personOnly) opened.answeredBy = "person";
    return opened;
  }

  private async stepWait(
    rs: RunState,
    pos: Position,
    phase: WaitPhase,
  ): Promise<Commit | undefined> {
    const gate = this.store.getGate(phase.gateId);
    if (!gate)
      return this.fail(
        pos,
        pos,
        `internal: gate ${phase.gateId} is missing`,
        [],
      );
    if (gate.status === "open") return undefined;
    // The row's answer counts only when the log holds it (decision 254).
    const reopen = reopenUnverifiedGate(this.store, rs.task.id, gate, pos);
    if (reopen) return reopen;
    // The runtime's own gate at a visit limit: no gate answer of the factory's graph, so it joins
    // no stage's answers and no edge condition reads it (339).
    if (phase.mode === "limit")
      return await this.afterVisitLimitGate(rs, pos, phase, gate);
    if (phase.gate === RUN_TO_GATE)
      return this.afterRunToGate(pos, phase, gate);
    const cancelled = this.cancelledAtGate(rs, pos, phase, gate);
    if (cancelled) return cancelled;
    const answer = answerOf(gate, phase.visit);
    const next = clone(pos);
    top(next).gateAnswers[`${gate.stage}/${gate.gate}`] = answer;
    const stage = this.graph.stage(phase.stage);
    const ctx =
      phase.mode === "requested"
        ? this.stageContext(rs.task.id, pos, stage, phase.visit)
        : this.scopeContext(pos, stage.name);
    const events = [
      newEvent(
        "gate.resumed",
        { gateId: gate.id, gate: gate.gate, mode: phase.mode },
        ctx,
      ),
      ...planApproval(
        stage,
        { ...gate, mode: phase.mode },
        phase.visit,
        () => this.store.events(rs.task.id),
        this.stageContext(rs.task.id, pos, stage, phase.visit),
      ),
    ];
    if (phase.mode === "requested") {
      const leaf = this.leaf(stage.name);
      const settings = this.settings(leaf);
      next.phase = {
        kind: "turn",
        stage: stage.name,
        visit: phase.visit,
        attempt: phase.attempt,
        requested: phase.requested,
        afterGate: gate.gate,
        followUp: this.store.putText(
          afterGatePrompt({
            stage: leaf,
            gateId: gate.id,
            answer,
            outputSchema: settings.outputSchema,
            requestable: leaf.gates.filter(
              (g) => !phase.requested.includes(g.name),
            ),
          }),
        ),
      };
    } else {
      next.phase = this.normalizeGates(stage, {
        kind: "gates",
        stage: stage.name,
        visit: phase.visit,
        index: phase.index + 1,
        skip: phase.skip,
        attempt: 1,
      });
    }
    return { step: "gate.resumed", position: next, events };
  }

  /** The step that cancels the task when the gate lists its answer in `x-ofs.cancel`. */
  private cancelledAtGate(
    rs: RunState,
    pos: Position,
    phase: WaitPhase,
    gate: GateRecord,
  ): Commit | undefined {
    const cancelled = cancelledAt(
      this.graph.stage(phase.stage),
      gate,
      this.store.eventsOf(rs.task.id, ["gate.answered"]),
    );
    if (cancelled === undefined) return undefined;
    const resumed = { gateId: gate.id, gate: gate.gate, mode: phase.mode };
    const ctx = this.scopeContext(pos, phase.stage);
    return {
      step: "task.cancelled",
      position: pos,
      status: "cancelled",
      events: [
        newEvent("gate.resumed", resumed, ctx),
        newEvent("task.cancelled", cancelled, ctx),
      ],
    };
  }

  /**
   * Fails the task. `resume` is where `retryTask` continues from: the failed step itself, with
   * the feedback the agent would have got next.
   */
  private fail(
    pos: Position,
    resume: Position,
    reason: string,
    events: NewEvent[],
    turn?: NewTurn,
  ): Commit {
    const commit: Commit = {
      step: "task.failed",
      position: resume,
      status: "failed",
      events: [
        ...events,
        newEvent(
          "task.failed",
          { reason, step: pos.phase.kind },
          this.scopeContext(pos),
        ),
      ],
    };
    if (turn) commit.turn = turn;
    return commit;
  }

  // -------------------------------------------------------------------------
  // Turns
  // -------------------------------------------------------------------------

  /** The task's documents for a stage's next turn: the files its agent can open and the prompt's section. */
  private turnDocuments(
    rs: RunState,
    sessionKey: string,
    visit: number,
    context: EventContext,
  ) {
    const turn = { taskId: rs.task.id, sessionKey, visit };
    const { scratch } = rs.workspace;
    return documentsForTurn(this.store, turn, scratch, context);
  }

  /** The request of one turn, as the driver gets it. */
  private turnRequest(
    rs: RunState,
    ask: TurnAsk,
    meta: TurnRequest["meta"],
    replay: string | undefined,
  ): TurnRequest {
    const request: TurnRequest = {
      taskId: rs.task.id,
      kind: ask.kind,
      worker: ask.worker,
      sessionKey: ask.sessionKey,
      cwd: rs.workspace.cwd,
      prompt: ask.prompt,
      meta,
      limits: ask.limits,
      signal: rs.signal,
    };
    // A turn that may not change files says so to the driver, which refuses its edits, deletes
    // and moves whatever the permission policy says (docs/harness.md).
    if (ask.review) request.review = true;
    if (ask.deliver) request.deliver = true;
    if (ask.readOnly) request.readOnly = true;
    if (replay !== undefined) request.replayContext = replay;
    // Set for every kind of turn: one agent process serves them all, and the driver decides who
    // may use the folder.
    const { scratch } = rs.workspace;
    if (scratch !== undefined) request.scratch = openScratch(scratch);
    return request;
  }

  /**
   * Throws when the run was stopped, the turn's agent may not work on the task, or it is at a
   * usage limit. Before anything of the turn is written: one that is not asked leaves no trace of
   * having begun.
   */
  private mayAsk(rs: RunState, request: TurnRequest): void {
    if (rs.signal.aborted) throw rs.signal.reason;
    const rule = this.roles.unattendedOf(rs.task.id);
    assertMayRun(rule, request.worker, rule?.passing[request.worker.id]);
    if (this.driver instanceof LimitedDriver) this.driver.admit(request);
  }

  /** Says once who was passed over for the turn's worker; a reviewer's is said where it is chosen. */
  private sayPassedOver(rs: RunState, { worker, review, context }: TurnAsk) {
    const { id } = rs.task;
    const passing = this.roles.unattendedOf(id)?.passing[worker.id];
    if (passing === undefined || review === true) return;
    const news = passedOverNews(this.store, id, passing, context);
    this.store.append(id, news, context);
  }

  private async turn(rs: RunState, asking: TurnAsk): Promise<AskedTurn> {
    // What a person wrote to this worker since its last prompt goes in front of this one. It
    // counts as delivered with the step's commit: a turn that is asked again carries it again.
    const { id } = asking.worker;
    const messages = pendingMessages(this.store, rs.task.id, id);
    const words = messages.map((m) => m.payload);
    const { kind, sessionKey, context, meta } = asking;
    const earlier = this.store.turns(rs.task.id, sessionKey);
    // Only a stage's turn may use the scratch folder, so only a stage's prompt names it.
    const scratch = kind === "stage" ? rs.workspace.scratch : undefined;
    const own = withScratchNote(asking.prompt, scratch, earlier);
    const prompt = withMessages(words, own);
    const ask = { ...asking, prompt };
    const cleanMeta: TurnRequest["meta"] = defined(meta);
    const replay = replayContext(earlier);
    const request = this.turnRequest(rs, ask, cleanMeta, replay);
    this.mayAsk(rs, request);
    // A turn that may not change files: its worktrees before it, to compare after it.
    const guard = this.turnGuard(rs);
    const guarded = {
      kind,
      review: ask.review,
      deliver: ask.deliver,
      readOnly: ask.readOnly,
      sessionKey,
      attempt: meta.attempt ?? 1,
      visit: meta.visit,
    };
    const trees = await guardBefore(guard, guarded);
    this.sayPassedOver(rs, ask);
    // Written before the step ends, in a transaction of its own: without it a turn of
    // twenty minutes leaves no trace until it returns (docs/events.md).
    const started: PayloadMap["turn.started"] = defined({
      kind,
      sessionKey,
      attempt: meta.attempt ?? 1,
      visit: meta.visit,
      trees,
      deliver: ask.deliver === true ? true : undefined,
      readOnly: ask.readOnly === true ? true : undefined,
    });
    const appended = this.store.append(
      rs.task.id,
      [newEvent("turn.started", started), ...notesOf(asking)],
      context,
    );
    // The turn is recorded while it runs, so that `ofs show <task> --times` made in another
    // process can split it instead of showing one line of forty minutes (394). The
    // record names the event above, so a row an earlier turn left behind is never read as this
    // one. Its times are the machine's clock, as the turn's own duration is: the store's may be a
    // test's, and recording a turn must move nothing in the task's log.
    const live = this.liveTurn(rs, sessionKey, appended);
    live.start(messages.map((m) => m.id));
    request.onToolCalls = (calls) => live.update(calls);
    // A session the turn opens is recorded as it opens, with what its agent reported for it, so a
    // turn that fails after that still leaves the level (405).
    request.onSession = (opened, configured) => {
      const event = sessionConfigured(request, opened, configured);
      this.store.append(rs.task.id, [event], reportedContext(context, opened));
    };
    // What a person writes while the turn runs goes into it, where its agent takes that.
    const during = new TurnMessages({
      store: this.store,
      taskId: rs.task.id,
      worker: id,
      carried: messages,
      signal: rs.signal,
      pollMs: this.cancelPollMs,
      onTaken: (ids) => live.took(ids),
    });
    request.onSteerable = during.begin;
    // Like a check's duration, read from the machine's clock: the store's may be a test's.
    const began = Date.now();
    let result: TurnResult;
    try {
      result = await this.driver.runTurn(request);
    } catch (error) {
      // The turn has returned, however it ended (see below), unless its runner died with it.
      this.endLiveTurn(live, error);
      // A failed turn is put back too, without hiding its error (if that fails, the next turn
      // puts it back); a crash does nothing on the way out (the next turn does).
      if (trees && !isSimulatedCrash(error))
        await guardAfter(guard, guarded, trees, context).catch(() => "");
      throw error;
    } finally {
      during.stop();
    }
    const heard = await during.taken(result);
    const said = [prompt, ...heard.map(({ text }) => text)].join("\n\n");
    // The turn's own time: `turn.completed` is appended when its step ends, which is later. It is
    // read before the record of the running turn is forgotten, so that waiting for the store's
    // writer never counts as the agent's time.
    const durationMs = Date.now() - began;
    // The turn has returned. Its record stays until the step that ends the turn is committed
    // (`commit`), so that whoever reads the task finds the turn's calls there or in the transcript
    // at every moment. A runner that is killed before this leaves its record too, and the lease it
    // stops renewing is what tells that record from a turn that is running (`times-running.ts`).
    live.detach();
    // The model and the reasoning level the agent reported, over what the factory asked for.
    const ctx = reportedContext(context, result);
    const undone = await this.undoneAfter(live, rs, () =>
      trees ? guardAfter(guard, guarded, trees, ctx) : undefined,
    );

    const sent = { ...ask, prompt: said };
    const turn = turnRecord(rs.task.id, sent, cleanMeta, result);
    const events = sessionEvents(earlier.at(-1), result, {
      sessionKey,
      replayed: replay !== undefined,
      ctx,
    });
    const completed: PayloadMap["turn.completed"] = defined({
      kind,
      sessionKey,
      attempt: meta.attempt ?? 1,
      visit: meta.visit,
      gate: kind === "gate" ? meta.gate : undefined,
      afterGate: kind === "stage" ? meta.gate : undefined,
      prompt: this.store.putText(said),
      reply: this.store.putText(result.text),
      toolCalls: result.toolCalls.length,
      usage: result.usage,
      stopReason: result.stopReason,
      limits: result.limits,
      durationMs,
      ...toolTime(result.toolCalls),
    });
    events.push(newEvent("turn.completed", completed, ctx));
    if (messages.length > 0) {
      const delivered = { messages: messages.map((m) => m.id), sessionKey };
      events.push(newEvent("message.delivered", delivered, ctx));
    }
    for (const { ids, at } of heard) {
      const delivered = { messages: ids, sessionKey, duringTurnAt: at };
      events.push(newEvent("message.delivered", delivered, ctx));
    }
    events.push(...permissionEvents(result, ctx));
    return { result, turn, events, undone };
  }

  /**
   * The writer of the record of the turn in flight (`live-turn.ts`, 394). It keeps the
   * tool calls in memory and writes them at most once every `LIVE_TURN_WRITE_MS`, so that the
   * agent's messages and the cancel watcher never wait for the store's writer on every call, and
   * nothing is written after the run was stopped.
   */
  private liveTurn(
    rs: RunState,
    sessionKey: string,
    appended: readonly OfsEvent[],
  ): LiveTurnWriter {
    const startedEvent = appended[0]?.id;
    return new LiveTurnWriter(
      this.store,
      {
        taskId: rs.task.id,
        sessionKey,
        startedEvent: startedEvent ?? "",
        runner: rs.runner,
      },
      defined({
        everyMs: this.liveTurnMs,
        stopped: () => rs.signal.aborted || startedEvent === undefined,
      }),
    );
  }

  /**
   * What the guard undid of a turn that has returned. When it fails, or the task was stopped
   * meanwhile, no step will end the turn, so its record ends here.
   */
  private async undoneAfter(
    live: LiveTurnWriter,
    rs: RunState,
    guard: () => Promise<string | undefined> | undefined,
  ): Promise<string | undefined> {
    try {
      const undone = await guard();
      if (rs.signal.aborted) throw rs.signal.reason;
      return undone;
    } catch (error) {
      this.endLiveTurn(live, error);
      throw error;
    }
  }

  /**
   * What becomes of the record of a turn that threw: a turn that failed has returned and its
   * record goes, but a runner whose process died with the turn leaves it, because a real kill
   * runs nothing at all — and the lease it stops renewing is what tells that record from a turn
   * that is running (`times-running.ts`).
   */
  private endLiveTurn(live: LiveTurnWriter, error: unknown): void {
    if (isSimulatedCrash(error)) live.detach();
    else live.finish();
  }

  /** What the guard of a turn that may not change files needs for this task. */
  private turnGuard(rs: RunState): TurnGuardContext {
    return {
      store: this.store,
      provider: this.workspaces,
      workspace: {
        paths: this.store.paths,
        repositories: this.factory.repositories,
        taskId: rs.task.id,
        request: rs.task.request,
        locks: rs.locks,
      },
    };
  }

  /** One conversation per task and worker. */
  private workerKey(taskId: string, worker: string): string {
    return workerSessionKey(taskId, worker);
  }

  /** `x-ofs.session: fresh` gives each visit of the stage its own conversation. */
  private stageKey(
    taskId: string,
    stage: Stage,
    visit: number,
    settings: StageSettings,
  ): string {
    return settings.session === "fresh"
      ? visitSessionKey(taskId, stage.worker, { stage: stage.name, visit })
      : this.workerKey(taskId, stage.worker);
  }

  // -------------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------------

  /**
   * Commits the stage's uncommitted work through the workspace provider (`x-ofs.defaults.commit:
   * auto`), before `stage.ended` records the head commit. After a crash between the commit and the
   * step, the stage's checks run again and find nothing left to commit.
   */
  private async commitWork(
    rs: RunState,
    stage: Stage,
    visit: number,
    ctx: EventContext,
  ): Promise<NewEvent[]> {
    if (!this.workspaces.commit || this.defaults().commit === "off") return [];
    const subject = `ofs: ${stage.name} (task ${rs.task.id})`;
    const commits = await this.workspaces.commit({
      paths: this.store.paths,
      repositories: this.factory.repositories,
      taskId: rs.task.id,
      request: rs.task.request,
      locks: rs.locks,
      message: subject,
    });
    return commits.map((c) =>
      newEvent("workspace.committed", { visit, ...c, subject }, ctx),
    );
  }

  /**
   * Delivers the work of a stage that carries `x-ofs.deliver`, after its commit: the runtime
   * pushes the task's branch and opens or updates the pull request (`src/deliver/`). A stage
   * without the setting delivers nothing and produces no event.
   */
  private async deliver(
    rs: RunState,
    stage: Stage,
    at: {
      visit: number;
      attempt: number;
      outputs: Json;
      /** The events of this step, which is not stored yet: the test plan is built from them too. */
      pending: readonly NewEvent[];
      /** The last look of a stage that syncs, just before the push. */
      beforePush?: BeforePush | undefined;
    },
    ctx: EventContext,
  ): Promise<DeliveryOutcome> {
    const spec = this.settings(stage).deliver;
    if (spec === undefined) return { events: [] };
    return stageDelivery(
      {
        paths: this.store.paths,
        taskId: rs.task.id,
        stage,
        visit: at.visit,
        attempt: at.attempt,
        spec,
        outputs: at.outputs,
        events: this.store.events(rs.task.id),
        pending: at.pending,
        beforePush: at.beforePush,
        landing: landingStages(this.graph.allStages()),
        tracker: factoryTracker(this.factory),
        commands: this.commands,
        identities: this.identities,
        // The log of a parent task, for the stack of a task started on top of another one.
        logOf: (taskId) => this.store.events(taskId),
        // On its own, before anything is pushed: a start with no end says the runtime died
        // mid-delivery, and the next process delivers again (docs/delivery.md).
        start: (payload) =>
          this.store.append(
            rs.task.id,
            [newEvent("deliver.started", payload)],
            ctx,
          ),
      },
      ctx,
    );
  }

  /**
   * Posts the review of a stage that carries `x-ofs.postReview` on the task's pull request
   * (`src/review/post-step.ts`), with no model call. A stage without the setting posts nothing and
   * produces no event, and a posting that fails never fails the task (docs/review.md).
   */
  private async postReview(
    rs: RunState,
    stage: Stage,
    at: { visit: number; outputs: Json },
    ctx: EventContext,
  ): Promise<NewEvent[]> {
    const spec = this.settings(stage).postReview;
    if (spec === undefined) return [];
    const outcome = await postStageReview(
      {
        paths: this.store.paths,
        taskId: rs.task.id,
        stage,
        visit: at.visit,
        spec,
        outputs: at.outputs,
        events: this.store.events(rs.task.id),
        commands: this.commands,
        identities: this.identities,
      },
      ctx,
    );
    return outcome.events;
  }

  private async head(rs: RunState): Promise<string | null> {
    return rs.workspace.git ? headCommit(rs.workspace.cwd) : null;
  }

  /**
   * A check and an `openIf` command run with a cleaned environment: the fixed list and the names
   * this machine passes through, plus what the runtime sets here, which wins (docs/config.md).
   * `OFS_TASK_BASE` is the base of the repository the command runs in, read from the task's log
   * and never from the worktree (`task-base.ts`); it is absent when the log holds none.
   */
  private async commandEnv(
    rs: RunState,
    stage: Stage,
  ): Promise<NodeJS.ProcessEnv> {
    return withTaskBase(
      buildCommandEnv(this.commands, this.ownEnv(rs, stage)),
      await this.taskBase(rs, rs.workspace.cwd),
    );
  }

  /**
   * `OFS_TASK_BASE` for a command running in `dir`: the base the log holds, measured from the
   * target the task last synced with, if it did (decision 409).
   */
  private taskBase(rs: RunState, dir: string): Promise<string | undefined> {
    const synced = syncedTarget(this.store.events(rs.task.id));
    return commandTaskBase(rs.workspace, dir, synced);
  }

  /** What the runtime sets for a command of its own, whatever the environment rule is. */
  private ownEnv(rs: RunState, stage: Stage): NodeJS.ProcessEnv {
    return { ...this.env, OFS_TASK_ID: rs.task.id, OFS_STAGE: stage.name };
  }

  private defaults(): Defaults {
    return factoryDefaults(this.factory);
  }

  /** The task's recorded decisions, from its log; none in a factory that declares none. */
  private decisions(taskId: string): Recording.TaskDecision[] {
    const { recording } = this;
    if (recording === undefined) return [];
    return recording.taskDecisions(
      this.store.eventsOf(taskId, recording.DECISION_EVENTS),
    );
  }

  /** The task's open decisions as a reviewer is shown them; none in a factory that records none. */
  private openDecisionLines(taskId: string): string[] | undefined {
    return this.recording?.openDecisionLines(this.decisions(taskId));
  }

  /** A gate's question with the task's open decisions under it, in a factory that records them. */
  private withOpenDecisions(taskId: string, prompt: string): string {
    return (
      this.recording?.withOpenDecisions(prompt, this.decisions(taskId)) ??
      prompt
    );
  }

  /**
   * Loads `decisions.ts` before a run of a factory with a stage that declares
   * `x-ofs.decisions`, as `loadProposal` does for its stage, and never for any other factory.
   */
  private async loadRecording(): Promise<void> {
    this.declares ??= this.graph.allStages().some((stage) => {
      const x = stage.ext["x-ofs"];
      return isObject(x) && x["decisions"] === true;
    });
    if (this.declares) this.recording ??= await import("./decisions.js");
  }

  /** `decisions.ts` for a stage that declares decisions; `run` loaded it. */
  private get recorder(): typeof Recording {
    if (this.recording === undefined)
      throw new Error("internal: decisions.ts is not loaded");
    return this.recording;
  }

  /** The decisions section of a declaring stage's prompt; nothing for any other stage. */
  private decisionsPrompt(taskId: string, settings: StageSettings) {
    return (
      settings.decisions &&
      this.recorder.decisionsSection(this.decisions(taskId))
    );
  }

  /**
   * The outputs a stage's turn is accepted with, or why it is asked again. A stage that records
   * decisions: each entry gets its id, from the task's list in the log. A review: the answers
   * must be consistent, and the verdict the task goes on with is the one the runtime derives
   * from them (docs/review.md). Any other stage: its outputs as they came.
   */
  private acceptOutputs(
    rs: RunState,
    settings: StageSettings,
    outputs: JsonObject,
  ) {
    if (settings.decisions)
      return this.recorder.stampDecisions(outputs, this.decisions(rs.task.id));
    return acceptReviewOutputs({
      review: settings.review !== undefined,
      outputs,
      events: () => this.store.events(rs.task.id),
      request: rs.task.request,
      workspace: rs.workspace,
    });
  }

  private settings(stage: Stage): StageSettings {
    const settings = stageSettings(stage, this.defaults());
    return this.recording?.withDecisions(settings) ?? settings;
  }

  private leaf(name: string): LeafStage {
    const stage = this.graph.stage(name);
    if (stage.kind !== "leaf")
      throw new Error(`stage ${name} is not a leaf stage`);
    return stage;
  }

  /**
   * The worker as this task runs it: the factory's worker under the machine's roles as they were
   * read for this step, with the reasoning level the task asked for for its role
   * (`ofs run --effort`), when it asked for one. That level is read from the task's own
   * `task.created`, so it holds for every session of the task, a resumed one, a retry and a
   * rework round alike.
   */
  private worker(id: string, taskId: string): EffectiveWorker {
    const worker = this.roles.of(taskId).workers[id];
    if (!worker) throw new ConfigError(`unknown worker ${id}`);
    return withTaskEffort(worker, this.effort(taskId));
  }

  /** The reasoning effort the task asked for, per role, from its `task.created`. */
  private effort(taskId: string): TaskEffort {
    return taskEffort(this.store.eventsOf(taskId, ["task.created"]));
  }

  /**
   * The worker a stage's turn runs on: its own, or — for a review stage — the reviewer recorded
   * when the visit started. The whole harness of a reviewer comes from that assignment, its
   * reasoning level included: the review policy resolved the level when it wrote
   * `review.assigned`, so the event and the turn cannot disagree (decision 398).
   */
  private stageWorker(
    id: string,
    taskId: string,
    assigned: Parameters<ReviewPolicy["reviewer"]>[1] | undefined,
  ): EffectiveWorker {
    const worker = this.worker(id, taskId);
    return assigned === undefined
      ? worker
      : this.roles.of(taskId).review.reviewer(worker, assigned);
  }

  /** The task's record; a task this store does not hold is an `UnknownTaskError`. */
  private taskRecord(taskId: string): TaskRecord {
    const task = this.store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    return task;
  }

  private validator(stage: string, schema: JsonObject): ValidateFunction {
    let validate = this.validators.get(stage);
    if (!validate) {
      try {
        validate = this.ajv.compile(schema);
      } catch (error) {
        throw new ConfigError(
          `stage ${stage}: x-ofs.outputSchema is not a valid JSON Schema (${error instanceof Error ? error.message : String(error)})`,
        );
      }
      this.validators.set(stage, validate);
    }
    return validate;
  }
}

/** The turn as the store keeps it in the transcript. */
function turnRecord(
  taskId: string,
  ask: TurnAsk,
  meta: TurnRequest["meta"],
  result: TurnResult,
): NewTurn {
  const turn: NewTurn = {
    taskId,
    sessionKey: ask.sessionKey,
    kind: ask.kind,
    prompt: ask.prompt,
    text: result.text,
    toolCalls: result.toolCalls,
    resumed: result.resumed,
    ...meta,
  };
  if (result.sessionId !== undefined) turn.sessionId = result.sessionId;
  if (result.usage) turn.usage = result.usage;
  if (result.stopReason !== undefined) turn.stopReason = result.stopReason;
  return turn;
}

/** What `sessionEvents` needs to know of the turn besides its result. */
interface SessionOfTurn {
  sessionKey: string;
  /** Whether the turn was sent with the replayed context of earlier turns. */
  replayed: boolean;
  ctx: EventContext;
}

/**
 * `session.started` when the turn did not resume the session of the last turn, `session.resumed`
 * when it resumed it under a new id, nothing otherwise.
 */
function sessionEvents(
  last: TurnRecord | undefined,
  result: TurnResult,
  session: SessionOfTurn,
): NewEvent[] {
  const { sessionKey, replayed, ctx } = session;
  if (!last || !result.resumed) {
    return [
      newEvent(
        "session.started",
        {
          sessionKey,
          sessionId: result.sessionId ?? null,
          replayed: replayed && !result.resumed,
        },
        ctx,
      ),
    ];
  }
  if (result.sessionId !== undefined && result.sessionId !== last.sessionId) {
    return [
      newEvent(
        "session.resumed",
        { sessionKey, sessionId: result.sessionId },
        ctx,
      ),
    ];
  }
  return [];
}

/** A `permission.decided` event for each tool call the policy decided. */
function permissionEvents(result: TurnResult, ctx: EventContext): NewEvent[] {
  return result.toolCalls.flatMap((call) =>
    call.permission === undefined
      ? []
      : [
          newEvent(
            "permission.decided",
            defined({
              tool: call.title,
              toolKind: call.kind,
              command: call.command,
              decision: call.permission,
              reason: call.permissionReason,
              rule: call.permissionRule,
              decidedAt: call.permissionAt,
            }),
            ctx,
          ),
        ],
  );
}
