/**
 * `AcpAgentDriver`: the `AgentDriver` the executor uses for real agents. It maps the
 * executor's `sessionKey` to an ACP session: a live session is reused; otherwise a recorded
 * session is loaded (`session/load`) when the agent can; otherwise — and when the loaded
 * session is gone or cannot be configured as the turn asks — a new session is opened with the
 * worker's system prompt and the executor's `replayContext`. One agent process serves every
 * session of the same adapter and workspace.
 */
import type {
  RequestPermissionRequest,
  RequestPermissionResponse,
  SessionUpdate,
} from "@agentclientprotocol/sdk";
import {
  DEFAULT_TURN_SETTINGS,
  turnLimits,
  type AgentDriver,
  type EffectiveWorker,
  type SessionTable,
  type TurnLimits,
  type TurnRequest,
  type TurnResult,
} from "../model/types.js";
import {
  AcpAgentProcess,
  authError,
  isAuthText,
  type AcpProcessOptions,
  type PromptOptions,
} from "./acp-client.js";
import type { AdapterConfig } from "./adapters.js";
import type { AcpAgentDriverOptions } from "./driver-options.js";
import { launchOf } from "./launch.js";
import { readingGitEnv, scratchEnv } from "../exec/scratch.js";
import { TaskStoppedError } from "../exec/task-stopped.js";
import { buildAgentEnv, stripFor } from "./env.js";
import { describeError, HarnessError } from "./errors.js";
import type { HarnessEventListener } from "./events.js";
import { limitError, limitKeyOf, repliedLimit } from "./limits.js";
import {
  defaultPermissionPolicy,
  type PermissionPolicy,
} from "./permissions.js";
import { permissionAnswer } from "./permissions-answer.js";
import { canonicalPath } from "./permissions-paths.js";
import { telemetry } from "../telemetry/telemetry.js";
import { savedOutputFolder } from "./permissions-saved.js";
import { decideTurnPermission, isTextOnly } from "./permissions-turn.js";
import { resolvePrices, type PriceTable } from "./prices.js";
import { AgentProcessPool } from "./process-pool.js";
import { freshAnswers } from "./session-retry.js";
import {
  type LiveSession,
  noteReported,
  type SessionForTurn,
  stillOpen,
  unanswered,
} from "./session-live.js";
import { MemorySessionTable } from "./session-table.js";
import {
  composeFirstPrompt,
  modelEnvOf,
  reasoningEnvOf,
  sessionMeta,
  toAcpMcpServers,
} from "./session-setup.js";
import { conversationOf } from "./conversation.js";
import { namesRepositoryFile, RepositoryGuard } from "./repository-guard.js";
import { TurnSteering } from "./steering.js";
import { permissionQuery } from "./tool-call.js";
import { type PreviousCost, turnUsage, usageEvent } from "./turn-usage.js";
import {
  askedSettings,
  ConfigWatch,
  levelKey,
  type ConfigureBase,
  noteConfigUpdate,
  reportOpened,
  TurnCollector,
} from "./turn.js";

export type { AcpAgentDriverOptions };

export class AcpAgentDriver implements AgentDriver {
  private readonly adapters: Record<string, AdapterConfig>;
  private readonly table: SessionTable;
  private readonly policy: PermissionPolicy;
  private readonly parentEnv: NodeJS.ProcessEnv;
  private readonly turnLimits: TurnLimits;
  private readonly requestTimeoutMs: number | undefined;
  private readonly cancelGraceMs: number | undefined;
  private readonly emit: HarnessEventListener | undefined;
  private readonly prices: PriceTable;
  private readonly previousCost: PreviousCost;
  private readonly processes = new AgentProcessPool();
  private readonly live = new Map<string, LiveSession>();
  private readonly queues = new Map<string, Promise<unknown>>();
  private closed = false;

  constructor(options: AcpAgentDriverOptions) {
    this.adapters = options.adapters;
    this.table = options.sessions ?? new MemorySessionTable();
    this.policy = options.policy ?? defaultPermissionPolicy();
    this.parentEnv = options.env ?? process.env;
    this.turnLimits = options.turnLimits ?? turnLimits(DEFAULT_TURN_SETTINGS);
    this.requestTimeoutMs = options.requestTimeoutMs;
    this.cancelGraceMs = options.cancelGraceMs;
    this.emit = options.onEvent;
    this.prices = resolvePrices(options.prices);
    this.previousCost = options.previousCost ?? (() => undefined);
  }

  /** Runs turns of the same `sessionKey` one after another. */
  runTurn(request: TurnRequest): Promise<TurnResult> {
    const previous = this.queues.get(request.sessionKey) ?? Promise.resolve();
    const next = previous.catch(() => undefined).then(() => this.turn(request));
    this.queues.set(request.sessionKey, next);
    void next
      .finally(() => {
        if (this.queues.get(request.sessionKey) === next)
          this.queues.delete(request.sessionKey);
      })
      .catch(() => undefined);
    return next;
  }

  limitKey({ harness }: EffectiveWorker): string {
    return limitKeyOf(harness, this.adapters[harness.type], this.parentEnv);
  }

  async close(): Promise<void> {
    this.closed = true;
    this.live.clear();
    await this.processes.close();
  }

  /** Stops the processes only this task's turns used; its sessions stay in the session table. */
  async closeTask(taskId: string): Promise<void> {
    await this.processes.closeTask(taskId);
    for (const [key, session] of this.live)
      if (session.process.exited) this.live.delete(key);
  }

  private adapterFor(request: TurnRequest): [string, AdapterConfig] {
    const name = request.worker.harness.type;
    const adapter = this.adapters[name];
    if (!adapter) {
      throw new HarnessError(
        "capability-mismatch",
        name,
        `No adapter for harness type \`${name}\`. Known adapters: ${Object.keys(this.adapters).toSorted().join(", ")}.`,
      );
    }
    return [name, adapter];
  }

  private async processFor(
    request: TurnRequest,
    adapter: AdapterConfig,
    cwd: string,
    modelEnv: Record<string, string>,
  ): Promise<[string, AcpAgentProcess]> {
    const name = request.worker.harness.type;
    const key = JSON.stringify([name, cwd, modelEnv]);
    const { scratch } = request;
    const own = scratch === undefined ? {} : scratchEnv(scratch);
    const options: AcpProcessOptions = {
      name,
      ...launchOf(adapter, { cwd, scratch }),
      env: buildAgentEnv(this.parentEnv, {
        strip: stripFor(adapter, this.parentEnv),
        // What the machine's config gives the adapter wins, a temporary folder too.
        extra: {
          ...readingGitEnv(this.parentEnv),
          ...own,
          ...adapter.env,
          ...modelEnv,
        },
      }),
      cwd,
      declared: adapter.capabilities,
    };
    if (this.requestTimeoutMs !== undefined)
      options.requestTimeoutMs = this.requestTimeoutMs;
    if (this.cancelGraceMs !== undefined)
      options.cancelGraceMs = this.cancelGraceMs;
    const start = () => AcpAgentProcess.start(options);
    return [key, await this.processes.get(key, request.taskId, start)];
  }

  private async openSession(
    request: TurnRequest,
    name: string,
    adapter: AdapterConfig,
    cwd: string,
  ): Promise<SessionForTurn> {
    const modelEnv = modelEnvOf(adapter, request.worker);
    const reasoningEnv = reasoningEnvOf(adapter, request.worker);
    const [processKey, proc] = await this.processFor(request, adapter, cwd, {
      ...modelEnv,
      ...reasoningEnv,
    });

    // A worker whose model or level changed since the last turn has its session loaded again and
    // configured for them, as a new process does.
    const asked = askedSettings(request.worker);
    const record = this.table.get(request.sessionKey);
    const fresh = unanswered(record);
    const live = this.live.get(request.sessionKey);
    if (live && stillOpen(live, { process: proc, cwd, adapter: name, asked })) {
      this.emit?.({
        type: "session",
        sessionKey: request.sessionKey,
        adapter: name,
        sessionId: live.sessionId,
        action: "reuse",
      });
      return { live, action: "reuse", resumed: true, fresh };
    }
    this.live.delete(request.sessionKey);

    const textOnly = isTextOnly(request.kind);
    const meta = sessionMeta(adapter, request.worker, textOnly);
    const mcpServers = toAcpMcpServers(request.worker.mcpServers);
    // Configured through a watch that keeps the options the agent last gave (405).
    const base: ConfigureBase = {
      adapterName: name,
      adapter,
      worker: request.worker,
      sessionKey: request.sessionKey,
      modelInEnv: Object.keys(modelEnv).length > 0,
      reasoningInEnv: Object.keys(reasoningEnv).length > 0,
    };
    if (this.emit) base.emit = this.emit;

    if (
      record &&
      record.adapter === name &&
      canonicalPath(record.cwd) === cwd &&
      adapter.capabilities.loadSession &&
      proc.canLoad
    ) {
      // History replayed during load is not part of this turn: ignore it (not its settings), refuse tools.
      const watch = new ConfigWatch(proc, request, base);
      proc.attach(record.sessionId, watch.handlers);
      try {
        const loaded = await proc.loadSession({
          sessionId: record.sessionId,
          cwd,
          mcpServers,
          ...(meta ? { _meta: meta } : {}),
        });
        const settings = await watch.configure(
          { sessionId: record.sessionId, action: "load" },
          loaded,
        );
        const session: LiveSession = {
          ...settings,
          processKey,
          process: proc,
          sessionId: record.sessionId,
          adapter: name,
          cwd,
          asked,
          turns: record.turns,
          lastReportedCost: this.previousCost(request, record.sessionId),
        };
        this.live.set(request.sessionKey, session);
        this.emit?.({
          type: "session",
          sessionKey: request.sessionKey,
          adapter: name,
          sessionId: record.sessionId,
          action: "load",
        });
        return { live: session, action: "load", resumed: true, fresh };
      } catch (error) {
        // The handlers are dropped, and the session itself is left to the process: no tidying up
        // is attempted here, because `session/close` can take the process with it and the turn
        // this is recovering needs a live one (400).
        proc.detach(record.sessionId);
        if (!freshAnswers(error, proc)) throw error;
        this.emit?.({
          type: "load-failed",
          sessionKey: request.sessionKey,
          adapter: name,
          sessionId: record.sessionId,
          message: describeError(error),
        });
      }
    }

    const created = await proc.newSession({
      cwd,
      mcpServers,
      ...(meta ? { _meta: meta } : {}),
    });
    const watch = new ConfigWatch(proc, request, base);
    proc.attach(created.sessionId, watch.handlers);
    const settings = await watch.configure(
      { sessionId: created.sessionId, action: "new" },
      created,
    );
    const session: LiveSession = {
      ...settings,
      processKey,
      process: proc,
      sessionId: created.sessionId,
      adapter: name,
      cwd,
      asked,
      turns: 0,
    };
    this.live.set(request.sessionKey, session);
    this.emit?.({
      type: "session",
      sessionKey: request.sessionKey,
      adapter: name,
      sessionId: created.sessionId,
      action: "new",
    });
    return { live: session, action: "new", resumed: false, fresh: true };
  }

  private answerPermission(
    request: TurnRequest,
    cwd: string,
    collector: TurnCollector,
    params: RequestPermissionRequest,
  ): RequestPermissionResponse {
    const tool = params.toolCall;
    const query = permissionQuery(tool, cwd);
    const { kind, title, command } = query;
    const adapter = this.adapterFor(request)[1];
    const saved = savedOutputFolder(adapter.savedOutput, {
      id: params.sessionId,
      cwd,
      env: { ...this.parentEnv, ...adapter.env },
    });
    const decision =
      namesRepositoryFile(adapter.ways, query) ??
      decideTurnPermission(
        this.policy,
        query,
        { ...request, tmpdir: adapter.env?.["TMPDIR"] },
        saved,
      );
    const answer = permissionAnswer(decision, params.options);
    collector.recordPermission(tool, answer);
    this.emit?.({
      type: "permission",
      sessionKey: request.sessionKey,
      toolCallId: tool.toolCallId,
      kind,
      title,
      ...(command !== undefined ? { command } : {}),
      decision: answer.decision,
      reason: answer.reason,
    });
    return answer.response;
  }

  private record(sessionKey: string, live: LiveSession): void {
    const { adapter, sessionId, cwd, turns } = live;
    this.table.put({ sessionKey, adapter, sessionId, cwd, turns });
  }

  /**
   * Throws for a turn refused for a usage limit. Its session is recorded though no turn completed,
   * and so is that of a turn cut by a stop of its task: the task goes on in this conversation.
   */
  private throwLimit(
    limited: HarnessError | undefined,
    { sessionKey, signal }: TurnRequest,
    live: LiveSession,
  ): void {
    if (limited !== undefined || signal?.reason instanceof TaskStoppedError)
      this.record(sessionKey, live);
    if (limited !== undefined) throw limited;
  }

  private async turn(request: TurnRequest): Promise<TurnResult> {
    if (this.closed)
      throw new HarnessError(
        "agent-exited",
        request.worker.harness.type,
        "The driver is closed.",
      );
    const [name, adapter] = this.adapterFor(request);
    const cwd = canonicalPath(request.cwd);
    const guard = new RepositoryGuard(name, adapter.ways, cwd);
    guard.check();
    const opened = await telemetry.span("session.start", {}, () =>
      this.openSession(request, name, adapter, cwd),
    );
    const { live } = opened;
    const proc = live.process;
    reportOpened(request, opened);
    const pinned = Object.keys(modelEnvOf(adapter, request.worker)).length > 0;
    const noteConfig = (update: SessionUpdate) =>
      noteConfigUpdate(live, update, adapter, pinned);

    const collector = new TurnCollector(
      request.sessionKey,
      this.emit,
      Date.now,
      request.onToolCalls,
      conversationOf(request.results, cwd, this.parentEnv, adapter),
    );
    const steering = new TurnSteering(live, adapter, this.cancelGraceMs);
    proc.attach(live.sessionId, {
      onUpdate: (n) => {
        // A level changed during the turn is told at once: the turn may yet fail (405).
        if (noteConfig(n.update))
          reportOpened(request, { ...opened, action: "reuse" });
        for (const to of [collector, guard, steering]) to.onUpdate(n.update);
      },
      onPermission: (p) => this.answerPermission(request, cwd, collector, p),
    });

    const text = opened.fresh
      ? composeFirstPrompt(
          adapter,
          request.worker,
          request.prompt,
          request.replayContext,
        )
      : request.prompt;
    let response;
    try {
      const promptOptions: PromptOptions = {
        limits: request.limits ?? this.turnLimits,
        signal: guard.signal(request.signal),
        goOn: () =>
          adapter.ways?.endsOnRefusal ? collector.goOn() : undefined,
      };
      const answered = proc.prompt(
        live.sessionId,
        [{ type: "text", text }],
        promptOptions,
      );
      steering.offer(request);
      response = await answered;
    } catch (error) {
      if (proc.exited) this.live.delete(request.sessionKey);
      const limited = limitError(error, adapter.limits, proc.limits);
      this.throwLimit(limited, request, live);
      throw guard.found ?? error;
    } finally {
      await steering.end();
      // Between turns only a change of the session's settings is kept (the level the next turn reports).
      proc.attach(live.sessionId, {
        onUpdate: (n) => noteConfig(n.update),
        onPermission: () => ({ outcome: { outcome: "cancelled" } }),
      });
    }

    const collected = collector.result();
    if (collected.toolCalls.length === 0 && isAuthText(collected.text))
      throw authError(name);
    const limited = repliedLimit(name, adapter.limits, collected.text);
    this.throwLimit(limited, request, live);

    live.turns += 1;
    this.record(request.sessionKey, live);

    const result: TurnResult = {
      text: collected.text,
      resumed: opened.resumed,
      toolCalls: collected.toolCalls,
      stopReason: response.stopReason,
      sessionId: live.sessionId,
    };
    steering.note(result);
    if (collected.conversation !== undefined)
      result.conversation = collected.conversation;
    noteReported(result, live);
    live.recorded = levelKey(live); // the turn's result records it
    const usage = turnUsage({
      reported: response.usage,
      costUsd: collected.reportedCostUsd,
      previousCostUsd: live.lastReportedCost,
      model: live.model ?? request.worker.harness.model,
      adapter: name,
      prices: this.prices,
    });
    if (collected.reportedCostUsd !== undefined)
      live.lastReportedCost = collected.reportedCostUsd;
    if (usage !== undefined) {
      result.usage = usage;
      this.emit?.(
        usageEvent(request.sessionKey, usage, collected.reportedCostUsd),
      );
    }
    return result;
  }
}
