import { randomUUID } from "node:crypto";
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
import {
  turnCutOf,
  turnLimits,
  type TurnCut,
  type TurnLimits,
} from "../model/types.js";
import { runCommand } from "./commands.js";
import {
  ConfigError,
  factoryDefaults,
  gateCondition,
  gateSettings,
  stageSettings,
  type Defaults,
  type StageSettings,
} from "./config.js";
import {
  isSimulatedCrash,
  LeaseLostError,
  TaskBusyError,
  UnknownTaskError,
} from "./errors.js";
import {
  newEvent,
  type EdgeOption,
  type EventContext,
  type NewEvent,
  type PayloadMap,
  type RiskTier,
  type TurnCutPayload,
} from "./events.js";
import { BlueprintIndex } from "./graph.js";
import { rootRunId } from "./ids.js";
import type { Frame, GateAnswer, Phase, Position } from "./position.js";
import {
  afterGatePrompt,
  edgePrompt,
  gateDecisionPrompt,
  replayContext,
  retryPrompt,
  stageProtocol,
  stagePrompt,
} from "./prompts.js";
import { ReviewPolicy } from "../review/policy.js";
import { parseEdgeReply, parseGateReply, parseStageReply } from "./protocol.js";
import {
  TERMINAL_STATUSES,
  type GateRecord,
  type NewTurn,
  type Store,
  type TaskRecord,
  type TaskStatus,
} from "./store.js";
import {
  DirectoryWorkspaces,
  headCommit,
  type PreparedWorkspace,
  type WorkspaceProvider,
} from "./workspace.js";
import {
  checkStageOutputs,
  evidenceStartRefusal,
  planApproval,
  planGatePrompt,
  planRecorded,
  proofPrompt,
  refuseGateRequest,
  stageEvidence,
} from "../proof/hooks.js";

export const DEFAULT_LEASE_TTL_MS = 60_000;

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
  leaseTtlMs?: number;
  /** Called after each committed step. Tests throw `SimulatedCrash` here to kill the run. */
  onStep?: (info: StepInfo) => void;
  /** Extra environment for check and `openIf` commands (never logged). */
  env?: NodeJS.ProcessEnv;
  /**
   * Complete the task as soon as this stage is done (after its checks and gates, before its
   * edges are followed). Used by benchmarks that target one stage. The result holds that stage's outputs.
   */
  stopAfterStage?: string;
  /** The review policy of review stages (`x-ofs.review`): the machine's role mappings. Default: no mappings. */
  review?: ReviewPolicy;
}

export interface RunOutcome {
  taskId: string;
  status: TaskStatus;
  failureReason?: string;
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
}

interface RunState {
  task: TaskRecord;
  workspace: PreparedWorkspace;
  signal: AbortSignal;
}

type EdgesPhase = Extract<Phase, { kind: "edges" }>;
type EnterPhase = Extract<Phase, { kind: "enter" }>;
type TurnPhase = Extract<Phase, { kind: "turn" }>;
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

/** Drops undefined values so payloads stay plain JSON. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined),
  ) as T;
}

/**
 * Walks a task through the blueprint. Every decision between stages is made in code, or by a
 * scope worker choosing from a list the code built. Each step's events and the new position are
 * appended to the factory's log in one transaction before the next step starts.
 */
export class Executor {
  readonly factory: EffectiveFactory;
  readonly store: Store;
  private readonly driver: AgentDriver;
  private readonly workspaces: WorkspaceProvider;
  private readonly graph: BlueprintIndex;
  private readonly leaseTtlMs: number;
  private readonly onStep: ((info: StepInfo) => void) | undefined;
  private readonly env: NodeJS.ProcessEnv | undefined;
  private readonly stopAfterStage: string | undefined;
  private readonly reviews: ReviewPolicy;
  private readonly runnerId = randomUUID();
  private readonly validators = new Map<string, ValidateFunction>();
  private readonly ajv = new Ajv({ allErrors: true, strict: false });
  private runs = 0;
  private steps = 0;

  constructor(options: ExecutorOptions) {
    this.factory = options.factory;
    this.store = options.store;
    this.driver = options.driver;
    this.workspaces = options.workspaces ?? new DirectoryWorkspaces();
    this.graph = BlueprintIndex.of(options.factory);
    this.leaseTtlMs = options.leaseTtlMs ?? DEFAULT_LEASE_TTL_MS;
    this.onStep = options.onStep;
    this.env = options.env;
    this.stopAfterStage = options.stopAfterStage;
    this.reviews = options.review ?? new ReviewPolicy();
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------

  /**
   * Creates a queued task. `entryStage` starts it at any stage, also one inside a nested scope.
   * `risk` declares a risk tier for review stages (docs/review.md).
   */
  createTask(
    request: string,
    options: { entryStage?: string; risk?: RiskTier } = {},
  ): TaskRecord {
    const root = this.graph.root;
    let phase: Phase = { kind: "edges", attempt: 1 };
    if (options.entryStage !== undefined) {
      if (!this.graph.hasStage(options.entryStage)) {
        throw new Error(
          `entry stage ${options.entryStage} is not a stage of the blueprint`,
        );
      }
      const [first, ...rest] = this.graph.pathTo(options.entryStage);
      phase = { kind: "enter", stage: first as string, path: rest };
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
      const created: PayloadMap["task.created"] = { request, position };
      if (options.entryStage !== undefined)
        created.entryStage = options.entryStage;
      if (options.risk !== undefined) created.risk = options.risk;
      this.store.append(
        taskId,
        [
          newEvent("task.created", created),
          newEvent("scope.entered", { scope: root.name }),
        ],
        this.workerContext(runId, root.worker),
      );
      return this.store.getTask(taskId) as TaskRecord;
    });
  }

  /**
   * Runs the task until it completes, fails, or waits at a gate. Call again to continue (after a
   * gate answer, or after a crash: the task continues from its last committed step, and a turn
   * that was in flight is issued again).
   */
  async run(taskId: string): Promise<RunOutcome> {
    const initial = this.store.getTask(taskId);
    if (!initial) throw new UnknownTaskError(taskId);
    if (TERMINAL_STATUSES.includes(initial.status)) return this.outcome(taskId);

    this.runs += 1;
    const owner = `${this.runnerId}.${this.runs}`;
    const lease = this.store.acquireLease(taskId, owner, this.leaseTtlMs);
    if (!lease.ok) throw new TaskBusyError(taskId);
    const controller = new AbortController();
    const heartbeat = setInterval(
      () => {
        try {
          if (!this.store.renewLease(taskId, owner, this.leaseTtlMs))
            controller.abort(new LeaseLostError(taskId));
        } catch {
          // The store may be busy or closed; the next commit checks ownership again.
        }
      },
      Math.max(10, Math.floor(this.leaseTtlMs / 3)),
    );
    heartbeat.unref();

    const runner: { owner: string; takeover?: string; started: boolean } = {
      owner,
      started: false,
    };
    if (lease.previous !== undefined) {
      // A takeover is always logged, even if this run then finds nothing to do.
      runner.takeover = lease.previous;
      this.store.transaction(() =>
        this.appendRunnerEvent(taskId, runner, "started"),
      );
    }
    let crashed = false;
    let during = "prepare workspace";
    try {
      const workspace = await this.workspaces.prepare({
        paths: this.store.paths,
        repositories: this.factory.repositories,
        taskId,
        request: initial.request,
      });
      for (;;) {
        const task = this.store.getTask(taskId) as TaskRecord;
        if (TERMINAL_STATUSES.includes(task.status)) break;
        const pos = this.store.getPosition(taskId);
        during = pos.phase.kind;
        const commit = await this.step(
          { task, workspace, signal: controller.signal },
          pos,
        );
        if (!commit) break; // waiting for a gate answer
        if (!this.commit(taskId, runner, pos, commit)) break;
        this.steps += 1;
        this.onStep?.({ taskId, step: commit.step, count: this.steps });
      }
      if (runner.started) this.appendRunnerEvent(taskId, runner, "stopped");
      return this.outcome(taskId);
    } catch (error) {
      if (isSimulatedCrash(error)) {
        crashed = true;
      } else if (!(error instanceof LeaseLostError)) {
        this.recordError(taskId, runner, during, error);
      }
      throw error;
    } finally {
      clearInterval(heartbeat);
      if (!crashed) this.store.releaseLease(taskId, owner);
    }
  }

  outcome(taskId: string): RunOutcome {
    const task = this.store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    const outcome: RunOutcome = {
      taskId,
      status: task.status,
      openGates: this.store.listGates({ taskId, status: "open" }),
    };
    if (task.failureReason !== undefined)
      outcome.failureReason = task.failureReason;
    return outcome;
  }

  // -------------------------------------------------------------------------
  // Commit
  // -------------------------------------------------------------------------

  /** Appends the step's events and checkpoint. Returns false when the task was closed meanwhile. */
  private commit(
    taskId: string,
    runner: { owner: string; takeover?: string; started: boolean },
    before: Position,
    commit: Commit,
  ): boolean {
    return this.store.transaction(() => {
      const lease = this.store.leaseOwner(taskId);
      if (!lease || lease.owner !== runner.owner)
        throw new LeaseLostError(taskId);
      const task = this.store.getTask(taskId) as TaskRecord;
      // Cancelled while this step ran: drop the step, the loop stops.
      if (TERMINAL_STATUSES.includes(task.status)) return false;
      this.store.renewLease(taskId, runner.owner, this.leaseTtlMs);
      if (!runner.started) this.appendRunnerEvent(taskId, runner, "started");
      if (commit.turn) this.store.insertTurn(commit.turn);
      const status = commit.status ?? "running";
      this.store.append(
        taskId,
        [
          ...commit.events,
          newEvent("step.committed", {
            step: commit.step,
            status,
            position: commit.position,
          }),
        ],
        this.scopeContext(before),
      );
      return true;
    });
  }

  private appendRunnerEvent(
    taskId: string,
    runner: { owner: string; takeover?: string; started: boolean },
    what: "started" | "stopped",
  ): void {
    const context = { runId: rootRunId(taskId) };
    if (what === "started") {
      runner.started = true;
      const payload: PayloadMap["runner.started"] = { runner: runner.owner };
      if (runner.takeover !== undefined)
        payload.takeover = { previousRunner: runner.takeover };
      this.store.append(taskId, [newEvent("runner.started", payload)], context);
    } else {
      const status = (this.store.getTask(taskId) as TaskRecord).status;
      this.store.append(
        taskId,
        [newEvent("runner.stopped", { runner: runner.owner, status })],
        context,
      );
    }
  }

  private recordError(
    taskId: string,
    runner: { owner: string; takeover?: string; started: boolean },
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
    const worker = this.factory.workers[workerId];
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

  /** Computes the next step from a committed position. Returns undefined while a gate is open. */
  private async step(rs: RunState, pos: Position): Promise<Commit | undefined> {
    try {
      const phase = pos.phase;
      switch (phase.kind) {
        case "edges":
          return await this.stepEdges(rs, pos, phase);
        case "enter":
          return await this.stepEnter(rs, pos, phase);
        case "turn":
          return await this.stepTurn(rs, pos, phase);
        case "checks":
          return await this.stepChecks(rs, pos, phase);
        case "gates":
          return await this.stepGates(rs, pos, phase);
        case "wait":
          return this.stepWait(rs, pos, phase);
        case "done":
          return this.fail(
            pos,
            pos,
            "internal: a finished position was run again",
            [],
          );
      }
    } catch (error) {
      if (error instanceof ConfigError)
        return this.fail(pos, pos, error.message, []);
      throw error;
    }
  }

  private async stepEdges(
    rs: RunState,
    pos: Position,
    phase: EdgesPhase,
  ): Promise<Commit> {
    if (this.stopAfterStage !== undefined && phase.from === this.stopAfterStage)
      return this.stopAfter(pos, phase.from);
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

    if (edges.length === 1) {
      const edge = edges[0] as Edge;
      return this.follow(
        rs,
        pos,
        edge.to,
        { how: "code" },
        options,
        [],
        undefined,
      );
    }

    const maxAttempts = from
      ? this.settings(from).maxAttempts
      : this.defaults().maxAttempts;
    const worker = this.worker(frame.worker);
    const promptInput: Parameters<typeof edgePrompt>[0] = {
      request: rs.task.request,
      scope: scope.name,
      from,
      edges,
      stack: pos.stack,
    };
    if (phase.followUp !== undefined)
      promptInput.retry = this.store.readText(phase.followUp);
    const asked = await this.turn(
      rs,
      "edge",
      worker,
      this.workerKey(rs.task.id, worker.id),
      edgePrompt(promptInput),
      ctx,
      {
        stage: from?.name,
        scope: scope.name,
        attempt: phase.attempt,
      },
      // An edge choice belongs to no stage: the factory's default limits apply.
      turnLimits(this.defaults().turn),
    );
    const parsed = parseEdgeReply(asked.result.text, edges.length);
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
    const edge = edges[parsed.value.index - 1] as Edge;
    const choice = defined({
      how: "model" as const,
      choice: parsed.value.index,
      reason: parsed.value.reason,
    });
    return this.follow(
      rs,
      pos,
      edge.to,
      choice,
      options,
      asked.events,
      asked.turn,
    );
  }

  /** Takes an edge to `target` (a sibling stage, or `end` of the current scope). */
  private async follow(
    rs: RunState,
    pos: Position,
    target: string,
    choice: { how: "code" | "model"; choice?: number; reason?: string },
    options: EdgeOption[],
    turnEvents: NewEvent[],
    turn: NewTurn | undefined,
  ): Promise<Commit> {
    const frame = top(pos);
    const from = pos.phase.kind === "edges" ? pos.phase.from : undefined;
    const fromVisit =
      from !== undefined ? frame.results[from]?.visit : undefined;
    const afterGates = Object.values(frame.gateAnswers)
      .filter(
        (a) => from !== undefined && a.stage === from && a.visit === fromVisit,
      )
      .map((a) => `${a.stage}/${a.gate}`);
    const kickback =
      afterGates.length > 0 &&
      target !== "end" &&
      this.store.visitCount(rs.task.id, target) > 0;
    const chosen: PayloadMap["edge.chosen"] = {
      scope: frame.scope,
      from: from ?? "start",
      to: target,
      ...choice,
      options,
      kickback,
    };
    if (afterGates.length > 0) chosen.afterGates = afterGates;
    const events: NewEvent[] = [
      ...turnEvents,
      newEvent("edge.chosen", chosen, this.scopeContext(pos, from)),
    ];
    const withTurn = (c: Commit): Commit => (turn ? { ...c, turn } : c);

    if (target !== "end") {
      return withTurn({
        step: "edge",
        position: withPhase(pos, { kind: "enter", stage: target }),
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
    const count = this.store.visitCount(taskId, stage.name) + 1;
    const ctx = this.stageContext(taskId, pos, stage, count);
    if (count > settings.maxVisits && !phase.force) {
      return this.fail(
        pos,
        pos,
        `stage ${stage.name} would be entered a ${ordinal(count)} time (maxVisits ${settings.maxVisits})`,
        [
          newEvent(
            "visit.limit",
            { visit: count, maxVisits: settings.maxVisits },
            ctx,
          ),
        ],
      );
    }
    if (!this.factory.workers[stage.worker]) {
      return this.fail(
        pos,
        pos,
        `stage ${stage.name} is staffed by unknown worker ${stage.worker}`,
        [],
      );
    }
    // Proof: a stage that collects evidence starts only after a person approved the proof plan.
    const refused = evidenceStartRefusal(stage, () =>
      this.store.events(taskId),
    );
    if (refused !== undefined) return this.fail(pos, pos, refused, []);
    const started: PayloadMap["stage.started"] = {
      visit: count,
      kind: stage.kind,
      mode: stage.worker === frame.worker ? "inline" : "child",
      headCommit: await this.head(rs),
      baseCommit: rs.workspace.baseCommit,
    };
    if (stage.kind === "leaf") started.session = settings.session;
    const events: NewEvent[] = [
      newEvent(
        "visit.counted",
        { visit: count, maxVisits: settings.maxVisits },
        ctx,
      ),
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
    next.phase = {
      kind: "turn",
      stage: stage.name,
      visit: count,
      attempt: 1,
      requested: [],
    };
    if (settings.review) {
      // A review stage: the risk tier decides between no reviewer turn and a reviewer chosen here.
      const plan = await this.reviews.plan({
        factory: this.factory,
        store: this.store,
        taskId,
        request: rs.task.request,
        stage,
        settings: settings.review,
        visit: count,
        workspace: rs.workspace,
        protocol: stageProtocol(stage, settings.outputSchema, stage.gates),
        context: ctx,
      });
      events.push(...plan.events);
      next.phase =
        plan.kind === "skip"
          ? {
              kind: "checks",
              stage: stage.name,
              visit: count,
              attempt: 1,
              requested: [],
              index: 0,
              outputs: plan.outputs,
            }
          : { ...next.phase, followUp: this.store.putText(plan.prompt) };
    }
    return { step: "stage.started", position: next, events };
  }

  private async stepTurn(
    rs: RunState,
    pos: Position,
    phase: TurnPhase,
  ): Promise<Commit> {
    const stage = this.leaf(phase.stage);
    const settings = this.settings(stage);
    const frame = top(pos);
    // A review stage's turns run on the reviewer recorded when the visit started.
    const assigned = settings.review
      ? this.reviews.assigned(this.store, rs.task.id, stage.name, phase.visit)
      : undefined;
    const worker = assigned
      ? this.reviews.reviewer(this.worker(stage.worker), assigned)
      : this.worker(stage.worker);
    const stageCtx = this.stageContext(rs.task.id, pos, stage, phase.visit);
    const ctx = assigned
      ? { ...stageCtx, adapter: assigned.adapter, model: assigned.model }
      : stageCtx;
    const requestable = stage.gates.filter(
      (g) => !phase.requested.includes(g.name),
    );
    const prompt =
      (phase.followUp && this.store.readText(phase.followUp)) ??
      stagePrompt({
        request: rs.task.request,
        stage,
        stack: pos.stack,
        outputSchema: settings.outputSchema,
        requestable,
      }) +
        proofPrompt(this.factory, stage, () => this.store.events(rs.task.id));
    const asked = await this.turn(
      rs,
      "stage",
      worker,
      this.stageKey(rs.task.id, stage, phase.visit, settings),
      prompt,
      ctx,
      {
        stage: stage.name,
        scope: frame.scope,
        visit: phase.visit,
        attempt: phase.attempt,
        gate: phase.afterGate,
      },
      turnLimits(settings.turn),
    );
    const reject = (reason: string): Commit =>
      this.reject(
        rs,
        pos,
        phase,
        stage,
        settings,
        reason,
        undefined,
        asked.events,
        asked.turn,
      );
    const parsed = parseStageReply(asked.result.text);
    if (!parsed.ok) return reject(parsed.error);

    const reply = parsed.value;
    if (reply.status === "needs_gate") {
      const declared = stage.gates.find((g) => g.name === reply.gate);
      if (!declared) {
        const names = stage.gates.map((g) => g.name);
        return reject(
          `gate ${reply.gate} is not declared on stage ${stage.name}${names.length ? ` (declared: ${names.join(", ")})` : " (it declares none)"}`,
        );
      }
      if (phase.requested.includes(declared.name))
        return reject(
          `gate ${declared.name} was already asked and answered in this visit`,
        );
      const planGate = refuseGateRequest(stage, declared.name);
      if (planGate !== undefined) return reject(planGate);
      const gateId = this.store.newGateId();
      const gs = gateSettings(stage, declared);
      const opened: PayloadMap["gate.opened"] = {
        gateId,
        gate: declared.name,
        mode: "requested",
        prompt: declared.prompt,
        expectedOutputs: declared.outputs,
        presented: reply.question,
        question: reply.question,
      };
      if (gs.answers) opened.answers = gs.answers;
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
      return {
        step: "gate.opened",
        position: next,
        status: "waiting_gate",
        turn: asked.turn,
        events: [...asked.events, newEvent("gate.opened", opened, ctx)],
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
    // Proof: agent-supplied evidence is logged as ignored; a plan stage's plan must be valid.
    const proof = checkStageOutputs(
      this.factory,
      stage,
      reply.outputs,
      phase,
      ctx,
    );
    const turnEvents = [...asked.events, ...proof.events];
    if (proof.reject !== undefined)
      return this.reject(
        rs,
        pos,
        phase,
        stage,
        settings,
        proof.reject,
        undefined,
        turnEvents,
        asked.turn,
      );
    if (settings.checks.length > 0) {
      const next = withPhase(pos, {
        kind: "checks",
        stage: stage.name,
        visit: phase.visit,
        attempt: phase.attempt,
        requested: phase.requested,
        index: 0,
        outputs: reply.outputs,
      });
      return {
        step: "turn",
        position: next,
        turn: asked.turn,
        events: turnEvents,
      };
    }
    const done = await this.completeStage(
      rs,
      pos,
      stage,
      phase.visit,
      phase.attempt,
      reply.outputs,
      phase.requested,
      turnEvents,
    );
    return { ...done, turn: asked.turn };
  }

  /** A rejected result or failed check: ask the same conversation again, or fail when out of attempts. */
  private reject(
    rs: RunState,
    pos: Position,
    phase: {
      stage: string;
      visit: number;
      attempt: number;
      requested: string[];
    },
    stage: LeafStage,
    settings: StageSettings,
    reason: string,
    details: string | undefined,
    events: NewEvent[],
    turn?: NewTurn,
  ): Commit {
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

  private async stepChecks(
    rs: RunState,
    pos: Position,
    phase: ChecksPhase,
  ): Promise<Commit> {
    const stage = this.leaf(phase.stage);
    const settings = this.settings(stage);
    const check = settings.checks[phase.index];
    if (!check)
      return this.completeStage(
        rs,
        pos,
        stage,
        phase.visit,
        phase.attempt,
        phase.outputs,
        phase.requested,
        [],
      );
    const started = Date.now();
    const run = await runCommand(check.run, {
      cwd: rs.workspace.cwd,
      timeoutMs: check.timeoutSeconds * 1000,
      env: this.commandEnv(rs, stage),
    });
    const passed = run.exitCode === 0;
    const ran = newEvent(
      "check.ran",
      {
        visit: phase.visit,
        attempt: phase.attempt,
        name: check.name,
        command: check.run,
        passed,
        exitCode: run.exitCode,
        timedOut: run.timedOut,
        durationMs: Date.now() - started,
        output: this.store.putText(run.output, { blob: true }),
      },
      this.stageContext(rs.task.id, pos, stage, phase.visit),
    );
    if (!passed) {
      const why = run.timedOut
        ? `timed out after ${check.timeoutSeconds}s`
        : `exited with code ${run.exitCode ?? "none"}`;
      return this.reject(
        rs,
        pos,
        phase,
        stage,
        settings,
        `check ${check.name} failed: \`${check.run}\` ${why}`,
        run.output,
        [ran],
      );
    }
    if (phase.index + 1 < settings.checks.length) {
      return {
        step: "check",
        position: withPhase(pos, { ...phase, index: phase.index + 1 }),
        events: [ran],
      };
    }
    return this.completeStage(
      rs,
      pos,
      stage,
      phase.visit,
      phase.attempt,
      phase.outputs,
      phase.requested,
      [ran],
    );
  }

  private async completeStage(
    rs: RunState,
    pos: Position,
    stage: Stage,
    visit: number,
    attempt: number,
    outputs: Json,
    requested: string[],
    events: NewEvent[],
  ): Promise<Commit> {
    const ctx = this.stageContext(rs.task.id, pos, stage, visit);
    const committed = await this.commitWork(rs, stage, visit, ctx);
    // Proof: an evidence stage proves the approved plan on the committed work before it ends.
    const evidence = await stageEvidence({
      factory: this.factory,
      store: this.store,
      taskId: rs.task.id,
      stage,
      visit,
      attempt,
      workspace: rs.workspace,
      env: this.commandEnv(rs, stage),
      context: ctx,
    });
    if (evidence.fatal !== undefined)
      return this.fail(pos, pos, evidence.fatal, [...events, ...committed]);
    if (evidence.failed !== undefined) {
      const leaf = this.leaf(stage.name);
      const phase = { stage: stage.name, visit, attempt, requested };
      const all = [...events, ...committed, ...evidence.events];
      return this.reject(
        rs,
        pos,
        phase,
        leaf,
        this.settings(leaf),
        evidence.failed.reason,
        evidence.failed.details,
        all,
      );
    }
    const next = clone(pos);
    top(next).results[stage.name] = { visit, outputs };
    next.phase = this.normalizeGates(stage, {
      kind: "gates",
      stage: stage.name,
      visit,
      index: 0,
      skip: requested,
      attempt: 1,
    });
    return {
      step: "stage.ended",
      position: next,
      events: [
        ...events,
        newEvent("output.accepted", { visit, attempt, outputs }, ctx),
        ...committed,
        ...evidence.events,
        ...planRecorded(this.factory, stage, visit, outputs, ctx),
        newEvent(
          "stage.ended",
          { visit, headCommit: await this.head(rs) },
          ctx,
        ),
      ],
    };
  }

  /** Skips gates already answered in this visit; past the last gate, moves on to the edges. */
  private normalizeGates(stage: Stage, phase: GatesPhase): Phase {
    let index = phase.index;
    while (
      index < stage.gates.length &&
      phase.skip.includes((stage.gates[index] as Gate).name)
    )
      index += 1;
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
      const run = await runCommand(gs.openIf.run, {
        cwd: rs.workspace.cwd,
        timeoutMs: gs.openIf.timeoutSeconds * 1000,
        env: this.commandEnv(rs, stage),
      });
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
      const worker = this.worker(frame.worker);
      const promptInput: Parameters<typeof gateDecisionPrompt>[0] = {
        request: rs.task.request,
        stage,
        gate,
        condition,
        stack: pos.stack,
      };
      if (phase.followUp !== undefined)
        promptInput.retry = this.store.readText(phase.followUp);
      const asked = await this.turn(
        rs,
        "gate",
        worker,
        this.workerKey(rs.task.id, worker.id),
        gateDecisionPrompt(promptInput),
        ctx,
        {
          stage: stage.name,
          scope: frame.scope,
          visit: phase.visit,
          attempt: phase.attempt,
          gate: gate.name,
        },
        // A gate decision belongs to no stage either (docs/harness.md).
        turnLimits(this.defaults().turn),
      );
      turn = asked.turn;
      events.push(...asked.events);
      const parsed = parseGateReply(asked.result.text);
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
    events.push(newEvent("gate.evaluated", evaluated, ctx));
    const withTurn = (c: Commit): Commit => (turn ? { ...c, turn } : c);

    if (!evaluated.open) {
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

    const gateId = this.store.newGateId();
    const opened: PayloadMap["gate.opened"] = {
      gateId,
      gate: gate.name,
      mode: "completion",
      // Proof: the plan gate shows the whole plan, every command included.
      prompt:
        planGatePrompt(this.factory, stage, gate, phase.visit, () =>
          this.store.events(rs.task.id),
        ) ?? gate.prompt,
      expectedOutputs: gate.outputs,
      presented: JSON.stringify(
        frame.results[stage.name]?.outputs ?? null,
        null,
        2,
      ),
    };
    if (gs.answers) opened.answers = gs.answers;
    events.push(newEvent("gate.opened", opened, ctx));
    const next = withPhase(pos, {
      kind: "wait",
      gateId,
      stage: stage.name,
      gate: gate.name,
      visit: phase.visit,
      mode: "completion",
      attempt: 1,
      index: phase.index,
      requested: [],
      skip: phase.skip,
    });
    return withTurn({
      step: "gate.opened",
      position: next,
      status: "waiting_gate",
      events,
    });
  }

  private stepWait(
    rs: RunState,
    pos: Position,
    phase: WaitPhase,
  ): Commit | undefined {
    const gate = this.store.getGate(phase.gateId);
    if (!gate)
      return this.fail(
        pos,
        pos,
        `internal: gate ${phase.gateId} is missing`,
        [],
      );
    if (gate.status === "open") return undefined;
    const answer: GateAnswer = {
      stage: gate.stage,
      visit: phase.visit,
      gate: gate.gate,
      answeredBy: gate.answeredBy ?? "unknown",
    };
    if (gate.choice !== undefined) answer.choice = gate.choice;
    if (gate.text !== undefined) answer.text = gate.text;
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

  private async turn(
    rs: RunState,
    kind: TurnKind,
    worker: EffectiveWorker,
    sessionKey: string,
    prompt: string,
    context: EventContext,
    meta: {
      stage?: string | undefined;
      scope?: string;
      visit?: number;
      attempt?: number;
      gate?: string | undefined;
    },
    limits: TurnLimits,
  ): Promise<{ result: TurnResult; turn: NewTurn; events: NewEvent[] }> {
    const cleanMeta = defined(meta) as TurnRequest["meta"];
    const request: TurnRequest = {
      taskId: rs.task.id,
      kind,
      worker,
      sessionKey,
      cwd: rs.workspace.cwd,
      prompt,
      meta: cleanMeta,
      limits,
      signal: rs.signal,
    };
    const earlier = this.store.turns(rs.task.id, sessionKey);
    const replay = replayContext(earlier);
    if (replay !== undefined) request.replayContext = replay;
    if (rs.signal.aborted) throw rs.signal.reason;
    // The only event written before its step ends, in its own transaction: without it a turn of
    // twenty minutes leaves no trace until it returns. Information only (docs/events.md).
    const started: PayloadMap["turn.started"] = defined({
      kind,
      sessionKey,
      attempt: meta.attempt ?? 1,
      visit: meta.visit,
    });
    this.store.append(rs.task.id, [newEvent("turn.started", started)], context);
    const result = await this.driver.runTurn(request);
    if (rs.signal.aborted) throw rs.signal.reason;

    const turn: NewTurn = {
      taskId: rs.task.id,
      sessionKey,
      kind,
      prompt,
      text: result.text,
      toolCalls: result.toolCalls,
      resumed: result.resumed,
      ...cleanMeta,
    };
    if (result.sessionId !== undefined) turn.sessionId = result.sessionId;
    if (result.usage) turn.usage = result.usage;
    if (result.stopReason !== undefined) turn.stopReason = result.stopReason;

    const ctx: EventContext =
      result.model !== undefined
        ? { ...context, model: result.model }
        : context;
    const events: NewEvent[] = [];
    const last = earlier[earlier.length - 1];
    if (!last || !result.resumed) {
      events.push(
        newEvent(
          "session.started",
          {
            sessionKey,
            sessionId: result.sessionId ?? null,
            replayed: replay !== undefined && !result.resumed,
          },
          ctx,
        ),
      );
    } else if (
      result.sessionId !== undefined &&
      result.sessionId !== last.sessionId
    ) {
      events.push(
        newEvent(
          "session.resumed",
          { sessionKey, sessionId: result.sessionId },
          ctx,
        ),
      );
    }
    const completed: PayloadMap["turn.completed"] = defined({
      kind,
      sessionKey,
      attempt: meta.attempt ?? 1,
      visit: meta.visit,
      gate: kind === "gate" ? meta.gate : undefined,
      afterGate: kind === "stage" ? meta.gate : undefined,
      prompt: this.store.putText(prompt),
      reply: this.store.putText(result.text),
      toolCalls: result.toolCalls.length,
      usage: result.usage,
      stopReason: result.stopReason,
    });
    events.push(newEvent("turn.completed", completed, ctx));
    for (const call of result.toolCalls) {
      if (call.permission === undefined) continue;
      events.push(
        newEvent(
          "permission.decided",
          defined({
            tool: call.title,
            toolKind: call.kind,
            command: call.command,
            decision: call.permission,
          }),
          ctx,
        ),
      );
    }
    return { result, turn, events };
  }

  /** One conversation per task and worker. */
  private workerKey(taskId: string, worker: string): string {
    return `${taskId}:${worker}`;
  }

  /** `x-ofs.session: fresh` gives each visit of the stage its own conversation. */
  private stageKey(
    taskId: string,
    stage: Stage,
    visit: number,
    settings: StageSettings,
  ): string {
    const base = this.workerKey(taskId, stage.worker);
    return settings.session === "fresh"
      ? `${base}:${stage.name}@${visit}`
      : base;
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
    const commits = await this.workspaces.commit({
      paths: this.store.paths,
      repositories: this.factory.repositories,
      taskId: rs.task.id,
      request: rs.task.request,
      message: `ofs: ${stage.name} (task ${rs.task.id})`,
    });
    return commits.map((c) =>
      newEvent("workspace.committed", { visit, ...c }, ctx),
    );
  }

  private async head(rs: RunState): Promise<string | null> {
    return rs.workspace.git ? headCommit(rs.workspace.cwd) : null;
  }

  private commandEnv(rs: RunState, stage: Stage): NodeJS.ProcessEnv {
    return {
      ...process.env,
      ...this.env,
      OFS_TASK_ID: rs.task.id,
      OFS_STAGE: stage.name,
    };
  }

  private defaults(): Defaults {
    return factoryDefaults(this.factory);
  }

  private settings(stage: Stage): StageSettings {
    return stageSettings(stage, this.defaults());
  }

  private leaf(name: string): LeafStage {
    const stage = this.graph.stage(name);
    if (stage.kind !== "leaf")
      throw new Error(`stage ${name} is not a leaf stage`);
    return stage;
  }

  private worker(id: string): EffectiveWorker {
    const worker = this.factory.workers[id];
    if (!worker) throw new ConfigError(`unknown worker ${id}`);
    return worker;
  }

  private validator(stage: string, schema: JsonObject): ValidateFunction {
    let validate = this.validators.get(stage);
    if (!validate) {
      try {
        validate = this.ajv.compile(schema);
      } catch (error) {
        throw new ConfigError(
          `stage ${stage}: x-ofs.outputSchema is not a valid JSON Schema (${(error as Error).message})`,
        );
      }
      this.validators.set(stage, validate);
    }
    return validate;
  }
}

function ordinal(n: number): string {
  const s =
    n % 100 >= 11 && n % 100 <= 13
      ? "th"
      : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}
