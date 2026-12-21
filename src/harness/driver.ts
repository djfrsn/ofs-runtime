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
  SessionConfigOption,
  SessionModeState,
} from "@agentclientprotocol/sdk";
import {
  DEFAULT_TURN_SETTINGS,
  turnLimits,
  type AgentDriver,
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
import { buildAgentEnv } from "./env.js";
import { describeError, HarnessError } from "./errors.js";
import type { HarnessEventListener } from "./events.js";
import {
  canonicalPath,
  defaultPermissionPolicy,
  type PermissionPolicy,
  type PermissionQuery,
} from "./permissions.js";
import { decideTurnPermission } from "./permissions-turn.js";
import { resolvePrices, type PriceTable, type PricesConfig } from "./prices.js";
import { AgentProcessPool } from "./process-pool.js";
import { MemorySessionTable } from "./session-table.js";
import {
  composeFirstPrompt,
  configureSession,
  type ConfigureContext,
  modelEnvOf,
  sessionMeta,
  toAcpMcpServers,
} from "./session-setup.js";
import { turnUsage, usageEvent } from "./turn-usage.js";
import { toolCommand, toolName, toolPaths, TurnCollector } from "./turn.js";

export interface AcpAgentDriverOptions {
  /** Adapter table (see `resolveAdapters`). */
  adapters: Record<string, AdapterConfig>;
  /** Where sessions are recorded between turns and runs. Default: in memory. */
  sessions?: SessionTable;
  /** Permission policy for every agent. Default: `defaultPermissionPolicy()`. */
  policy?: PermissionPolicy;
  /** The parent environment the agent environment is derived from. Default: `process.env`. */
  env?: NodeJS.ProcessEnv;
  /**
   * Limits for turns whose request carries none (the factory default; see `TurnRequest.limits`).
   * Default: the built-in stall limit and no limit on a turn's wall time.
   */
  turnLimits?: TurnLimits;
  /** Timeout for `initialize`, `session/new`, `session/load` and config requests. Default 120 s. */
  requestTimeoutMs?: number;
  /** Wait after `session/cancel` before the agent process is killed. Default 10 s. */
  cancelGraceMs?: number;
  /** Transcript events: text chunks, tool calls, permission decisions, session and config changes. */
  onEvent?: HarnessEventListener;
  /**
   * The machine config's `prices` section, over the built-in token prices: the estimate of a turn
   * whose adapter reports tokens but no cost (`prices.ts`). Omitted: the built-in prices alone.
   */
  prices?: PricesConfig | undefined;
}

interface LiveSession {
  processKey: string;
  process: AcpAgentProcess;
  sessionId: string;
  adapter: string;
  cwd: string;
  turns: number;
  /** Last cost the agent reported for this session, to turn cumulative figures into per-turn ones. */
  lastReportedCost?: number;
  /** The model selected when the session was opened or loaded, when known. */
  model?: string;
}

interface OpenedSession {
  live: LiveSession;
  resumed: boolean;
  /** True when this turn opens a new conversation (system prompt and replay go into the prompt). */
  fresh: boolean;
}

/**
 * Whether a failure of `session/load` (or of configuring the loaded session) is one a **new**
 * session on this process may answer: the recorded session is gone (`protocol`), or the loaded
 * session does not offer a setting the turn asks for (`config`), which ACP allows a load to do
 * and a fresh session may not (D-run-5, docs/harness.md). Anything else, and any failure on a
 * process that has already exited, is reported as it is: another session would not answer it,
 * and asking a dead process for one replaces the real cause with a closed connection (D-run-6).
 */
function freshAnswers(error: unknown, proc: AcpAgentProcess): boolean {
  if (proc.exited) return false;
  if (!(error instanceof HarnessError)) return true;
  return error.code === "protocol" || error.code === "config";
}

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
    const options: AcpProcessOptions = {
      name,
      command: adapter.command,
      args: adapter.args,
      env: buildAgentEnv(this.parentEnv, {
        strip: adapter.stripEnv,
        extra: { ...adapter.env, ...modelEnv },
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
  ): Promise<OpenedSession> {
    const modelEnv = modelEnvOf(adapter, request.worker);
    const [processKey, proc] = await this.processFor(
      request,
      adapter,
      cwd,
      modelEnv,
    );

    const live = this.live.get(request.sessionKey);
    if (
      live &&
      live.process === proc &&
      !proc.exited &&
      live.cwd === cwd &&
      live.adapter === name
    ) {
      this.emit?.({
        type: "session",
        sessionKey: request.sessionKey,
        adapter: name,
        sessionId: live.sessionId,
        action: "reuse",
      });
      return { live, resumed: true, fresh: false };
    }
    this.live.delete(request.sessionKey);

    const meta = sessionMeta(adapter, request.worker);
    const mcpServers = toAcpMcpServers(request.worker.mcpServers);
    const configure = (
      sessionId: string,
      configOptions: SessionConfigOption[] | null | undefined,
      modes: SessionModeState | null | undefined,
    ) => {
      const context: ConfigureContext = {
        process: proc,
        adapterName: name,
        adapter,
        worker: request.worker,
        sessionId,
        sessionKey: request.sessionKey,
        configOptions: configOptions ?? [],
        modes: modes ?? null,
        modelInEnv: Object.keys(modelEnv).length > 0,
      };
      if (this.emit) context.emit = this.emit;
      return configureSession(context);
    };

    const record = this.table.get(request.sessionKey);
    if (
      record &&
      record.adapter === name &&
      canonicalPath(record.cwd) === cwd &&
      adapter.capabilities.loadSession &&
      proc.canLoad
    ) {
      // History replayed during load is not part of this turn: ignore it, refuse tools.
      proc.attach(record.sessionId, {
        onUpdate: () => undefined,
        onPermission: () => ({ outcome: { outcome: "cancelled" } }),
      });
      try {
        const loaded = await proc.loadSession({
          sessionId: record.sessionId,
          cwd,
          mcpServers,
          ...(meta ? { _meta: meta } : {}),
        });
        const { model } = await configure(
          record.sessionId,
          loaded.configOptions,
          loaded.modes,
        );
        const session: LiveSession = {
          processKey,
          process: proc,
          sessionId: record.sessionId,
          adapter: name,
          cwd,
          turns: record.turns,
        };
        if (model !== undefined) session.model = model;
        this.live.set(request.sessionKey, session);
        this.emit?.({
          type: "session",
          sessionKey: request.sessionKey,
          adapter: name,
          sessionId: record.sessionId,
          action: "load",
        });
        return { live: session, resumed: true, fresh: false };
      } catch (error) {
        proc.detach(record.sessionId);
        if (!freshAnswers(error, proc)) throw error;
        // Give the loaded session up for good: an agent that keeps a live query per session
        // would hold this one until the process ends. `session/close` when it offers one.
        await proc.closeSession(record.sessionId);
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
    const { model } = await configure(
      created.sessionId,
      created.configOptions,
      created.modes,
    );
    const session: LiveSession = {
      processKey,
      process: proc,
      sessionId: created.sessionId,
      adapter: name,
      cwd,
      turns: 0,
    };
    if (model !== undefined) session.model = model;
    this.live.set(request.sessionKey, session);
    this.emit?.({
      type: "session",
      sessionKey: request.sessionKey,
      adapter: name,
      sessionId: created.sessionId,
      action: "new",
    });
    return { live: session, resumed: false, fresh: true };
  }

  private answerPermission(
    request: TurnRequest,
    cwd: string,
    collector: TurnCollector,
    params: RequestPermissionRequest,
  ): RequestPermissionResponse {
    const tool = params.toolCall;
    const kind = tool.kind ?? "other";
    const title = tool.title ?? "";
    const command = toolCommand(tool);
    const name = toolName(tool);
    const query: PermissionQuery = {
      kind,
      title,
      paths: toolPaths(tool),
      workspace: cwd,
    };
    if (name !== undefined) query.toolName = name;
    if (command !== undefined) query.command = command;
    const decision = decideTurnPermission(this.policy, query, request);
    // Answer with a one-time option only: an "always" answer would let later calls skip the policy.
    const wanted =
      decision.action === "allow"
        ? ["allow_once"]
        : ["reject_once", "reject_always"];
    const option = params.options.find((o) => wanted.includes(o.kind));
    let outcome: RequestPermissionResponse;
    let recorded: "allowed" | "denied" =
      decision.action === "allow" ? "allowed" : "denied";
    let reason = decision.reason;
    if (option) {
      outcome = { outcome: { outcome: "selected", optionId: option.optionId } };
    } else {
      const reject = params.options.find(
        (o) => o.kind === "reject_once" || o.kind === "reject_always",
      );
      outcome = reject
        ? { outcome: { outcome: "selected", optionId: reject.optionId } }
        : { outcome: { outcome: "cancelled" } };
      if (recorded === "allowed")
        reason = `${reason}; but the agent offered no one-time allow option`;
      recorded = "denied";
    }
    collector.recordPermission(tool, recorded);
    this.emit?.({
      type: "permission",
      sessionKey: request.sessionKey,
      toolCallId: tool.toolCallId,
      kind,
      title,
      ...(command !== undefined ? { command } : {}),
      decision: recorded,
      reason,
    });
    return outcome;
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
    const opened = await this.openSession(request, name, adapter, cwd);
    const { live } = opened;
    const proc = live.process;

    const collector = new TurnCollector(request.sessionKey, this.emit);
    proc.attach(live.sessionId, {
      onUpdate: (n) => collector.onUpdate(n.update),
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
      };
      if (request.signal) promptOptions.signal = request.signal;
      response = await proc.prompt(
        live.sessionId,
        [{ type: "text", text }],
        promptOptions,
      );
    } catch (error) {
      if (proc.exited) this.live.delete(request.sessionKey);
      throw error;
    } finally {
      proc.attach(live.sessionId, {
        onUpdate: () => undefined,
        onPermission: () => ({ outcome: { outcome: "cancelled" } }),
      });
    }

    const collected = collector.result();
    if (collected.toolCalls.length === 0 && isAuthText(collected.text))
      throw authError(name);

    live.turns += 1;
    this.table.put({
      sessionKey: request.sessionKey,
      adapter: name,
      sessionId: live.sessionId,
      cwd,
      turns: live.turns,
    });

    const result: TurnResult = {
      text: collected.text,
      resumed: opened.resumed,
      toolCalls: collected.toolCalls,
      stopReason: response.stopReason,
      sessionId: live.sessionId,
    };
    if (live.model !== undefined) result.model = live.model;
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
