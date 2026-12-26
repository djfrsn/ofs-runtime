/**
 * Collects one prompt turn from `session/update` notifications and permission decisions:
 * the agent's message text, its tool calls (with the policy's answers) and usage.
 */
import type {
  SessionConfigOption,
  SessionModeState,
  SessionUpdate,
  ToolCallUpdate,
} from "@agentclientprotocol/sdk";
import type {
  EffectiveWorker,
  OpenedSession,
  ToolCallRecord,
  TurnRequest,
  TurnResult,
} from "../model/types.js";
import type { ToolCallsListener } from "../model/tool-call.js";
import type { AcpAgentProcess, SessionHandlers } from "./acp-client.js";
import type { ConversationEntry } from "../model/conversation.js";
import type { AdapterConfig } from "./adapters.js";
import type { TurnConversation } from "./conversation.js";
import type { HarnessEventListener } from "./events.js";
import type { RecordedAnswer } from "./permissions-answer.js";
import type { LiveSession, SessionForTurn } from "./session-live.js";
import {
  currentValue,
  findOption,
  levelAfter,
  levelOf,
  sameValues,
} from "./options.js";
import { goOnPrompt, type Refusal } from "./refusals.js";
import {
  configureSession,
  type ConfigureContext,
  type SessionSettings,
} from "./session-setup.js";
import { statedCommand, toolCommand, type ToolInfo } from "./tool-call.js";

/** What configuring a session reads that does not depend on the session itself. */
export type ConfigureBase = Omit<
  ConfigureContext,
  "process" | "sessionId" | "configOptions" | "modes" | "latest"
>;

/** The calls of the agent process a session's configuration makes. */
type WatchedProcess = Pick<
  AcpAgentProcess,
  "setConfigOption" | "setMode" | "detach"
>;

/** The level of a live session as `LiveSession.recorded` keeps it. */
export function levelKey(live: LiveSession): string {
  return JSON.stringify(live.reasoning ?? null);
}

/**
 * Tells the executor of a session the driver opened or loaded for the turn, before its prompt, so
 * what the agent reported for it is recorded even when the turn fails (decision 405). A
 * session the driver keeps is told again only when its level changed since it was last recorded
 * (the agent changed it between turns).
 */
export function reportOpened(
  request: TurnRequest,
  opened: SessionForTurn,
): void {
  const { live } = opened;
  if (request.onSession === undefined) return;
  if (opened.action === "reuse" && live.recorded === levelKey(live)) return;
  const report: OpenedSession = {
    sessionId: live.sessionId,
    action: opened.action,
  };
  if (live.model !== undefined) report.model = live.model;
  if (live.reasoning !== undefined) report.reasoning = live.reasoning;
  request.onSession(report, true);
  live.recorded = levelKey(live);
}

/** The model and reasoning level a session is configured for, as one value to compare. */
export function askedSettings(worker: EffectiveWorker): string {
  const { model, reasoningLevel } = worker.harness;
  return JSON.stringify([model, reasoningLevel ?? null]);
}

/**
 * The config options of a session as the agent last gave them while the driver loads and
 * configures it: a `config_option_update` it sends (during `session/load`, or while it answers a
 * selection, as `session/set_mode` answers with none) or the answer to `session/set_config_option`,
 * whichever came last. The level and model the session is recorded with are read from these, so an
 * update the agent sent while it was being configured is not lost (decision 405).
 */
export class ConfigWatch {
  private latest: SessionConfigOption[] | undefined;
  private readonly proc: WatchedProcess;
  private readonly request: TurnRequest;
  private readonly base: ConfigureBase;
  private readonly adapter: AdapterConfig;

  constructor(proc: WatchedProcess, request: TurnRequest, base: ConfigureBase) {
    this.proc = proc;
    this.request = request;
    this.base = base;
    this.adapter = base.adapter;
  }

  /**
   * Selects the opened session's settings (`configureSession`) through this watch, and reads
   * the level as the agent last gave it. When a selection fails, the session is reported as not
   * configured and its handlers are dropped before the error goes on.
   */
  async configure(
    opened: { sessionId: string; action: "new" | "load" },
    answer: {
      configOptions?: SessionConfigOption[] | null;
      modes?: SessionModeState | null;
    },
  ): Promise<SessionSettings> {
    const context: ConfigureContext = {
      ...this.base,
      process: this.process,
      sessionId: opened.sessionId,
      configOptions: this.start(answer.configOptions, opened.action),
      modes: answer.modes ?? null,
      // Every step sees what the agent last gave, so a level it announced while it switched
      // mode is the one the selection compares with, and the model is read from the same.
      latest: () => this.latest,
    };
    try {
      return this.settle(await configureSession(context));
    } catch (error) {
      this.unconfigured(opened);
      this.proc.detach(opened.sessionId);
      throw error;
    }
  }

  /** The session's handlers until its turn takes over: settings kept, history ignored, tools refused. */
  readonly handlers: SessionHandlers = {
    onUpdate: ({ update }) => {
      if (update.sessionUpdate !== "config_option_update") return;
      const repeats =
        this.adapter.ways?.echoesAnswers === true &&
        sameValues(update.configOptions, this.latest);
      if (!repeats) this.updates += 1;
      this.latest = update.configOptions;
    },
    onPermission: () => ({ outcome: { outcome: "cancelled" } }),
  };

  /**
   * How many `config_option_update`s the agent has sent so far, without those in which one that
   * `echoesAnswers` only repeats what it said.
   */
  private updates = 0;

  /**
   * The calls the configuration makes. An answer's options are the latest unless an update came
   * while it was awaited: that update is newer than the answer, so the answer must not undo it.
   */
  readonly process: ConfigureContext["process"] = {
    setConfigOption: async (sessionId, configId, value) => {
      const before = this.updates;
      const options = await this.proc.setConfigOption(
        sessionId,
        configId,
        value,
      );
      if (this.updates === before) this.latest = options;
      return options;
    },
    setMode: (sessionId, modeId) => this.proc.setMode(sessionId, modeId),
  };

  /**
   * The options configuration starts from. A load: those of its answer, else (an answer may
   * leave its optional `configOptions` out) the last ones the agent sent meanwhile; the history
   * it replays comes before its answer. A new session: the last ones the agent sent for it, else
   * those of its answer; its id exists only once the agent answered, so an update for it comes
   * with or after the answer (`AcpAgentProcess` keeps one that comes before the driver attaches).
   */
  private start(
    given: SessionConfigOption[] | null | undefined,
    action: "new" | "load",
  ): SessionConfigOption[] {
    const answered = given ?? undefined;
    this.latest =
      (action === "new"
        ? (this.latest ?? answered)
        : (answered ?? this.latest)) ?? [];
    return this.latest;
  }

  /**
   * The level the agent last gave for the session; `selected` only once configuration reached
   * the end, where the worker's level was selected or already stood (`requested`).
   */
  private reasoning(requested: string | undefined): TurnResult["reasoning"] {
    return levelOf(this.latest ?? [], this.adapter, requested);
  }

  /** The settings configuration read, with the level as the agent last gave it. */
  private settle(settings: SessionSettings): SessionSettings {
    const out: SessionSettings = { ...settings };
    // A level that went by the environment alone stands over an option the agent has withdrawn.
    const reasoning =
      settings.reasoning ??
      this.reasoning(this.request.worker.harness.reasoningLevel);
    if (reasoning === undefined) delete out.reasoning;
    else out.reasoning = reasoning;
    return out;
  }

  /**
   * A session that opened but whose mode, model or reasoning level could not be selected: the
   * model and level the agent last gave for it are told, marked not configured, before the error
   * goes on, so the record keeps them (decision 405). The level is never `selected`: the
   * reasoning level is selected last, so a failure means the runtime's selection did not stand,
   * even when the agent's own level reads the same.
   */
  private unconfigured(opened: {
    sessionId: string;
    action: "new" | "load";
  }): void {
    if (this.request.onSession === undefined) return;
    const report: OpenedSession = { ...opened };
    const options = this.latest ?? [];
    const model = currentValue(findOption(options, this.adapter.modelVia));
    if (model !== undefined && model !== "") report.model = model;
    const reasoning = this.reasoning(undefined);
    if (reasoning !== undefined) report.reasoning = reasoning;
    this.request.onSession(report, false);
  }
}

/**
 * A `config_option_update` the agent sends on a live session, during a turn or between turns:
 * the model and reasoning level it reports now replace the ones read when the session opened,
 * so the next turn records them as they are (decision 405). A level the agent moved to is
 * its own (`default`), even when it has the name of the one the worker asked for: the runtime
 * selected nothing; an unchanged level keeps who decided it. The model is left as it is when the
 * adapter was started with it in its environment (`pinnedModel`), as `configureSession` does.
 * True when the update was a config update; any other changes nothing.
 */
export function noteConfigUpdate(
  live: SessionSettings,
  update: SessionUpdate,
  adapter: AdapterConfig,
  pinnedModel: boolean,
): boolean {
  if (update.sessionUpdate !== "config_option_update") return false;
  const options = update.configOptions;
  const model = currentValue(findOption(options, adapter.modelVia));
  if (!pinnedModel && model !== undefined && model !== "") live.model = model;
  const reasoning = levelAfter(options, adapter, live.reasoning);
  if (reasoning === undefined) delete live.reasoning;
  else live.reasoning = reasoning;
  return true;
}

/** The statuses of a tool call that end it (ACP `ToolCallStatus`). */
const FINAL_STATUS: ReadonlySet<string> = new Set(["completed", "failed"]);

/** A tool call after one report of it, and whether a reader of the running turn is told. */
interface Touched {
  record: ToolCallRecord;
  news: boolean;
}

export interface CollectedTurn {
  text: string;
  toolCalls: ToolCallRecord[];
  /** The last cost the agent reported during the turn, in USD. */
  reportedCostUsd?: number;
  /** What each call was given and what came back, the thinking and the to-do list; absent when nobody keeps them. */
  conversation?: ConversationEntry[];
}

export class TurnCollector {
  private readonly segments: string[] = [];
  private current = "";
  private lastMessageId: string | undefined;
  private readonly calls = new Map<string, ToolCallRecord>();
  /** Calls whose command came from the call itself (`rawInput.command`), not from a title. */
  private readonly statedCommands = new Set<string>();
  private reportedCost: number | undefined;
  /** What was refused since the agent last wrote text. */
  private refused: Refusal[] = [];
  private readonly sessionKey: string;
  private readonly emit: HarnessEventListener | undefined;
  private readonly now: () => number;
  private readonly onCalls: ToolCallsListener | undefined;
  private readonly conversation: TurnConversation | undefined;

  /**
   * `now` is the clock the times of tool calls are read from, in milliseconds (tests inject one).
   * `onCalls` is told the calls so far each time one starts, writes or ends and when the agent
   * thinks, so that the turn can be reported while it runs (`TurnRequest.onToolCalls`).
   * `conversation` is given what the calls' records leave out.
   */
  constructor(
    sessionKey: string,
    emit?: HarnessEventListener,
    now: () => number = Date.now,
    onCalls?: ToolCallsListener,
    conversation?: TurnConversation,
  ) {
    this.sessionKey = sessionKey;
    this.emit = emit;
    this.now = now;
    this.onCalls = onCalls;
    this.conversation = conversation;
    if (conversation?.begins(this.time()) === true) this.report();
  }

  private time(): string {
    return new Date(this.now()).toISOString();
  }

  private closeSegment(): void {
    if (this.current.trim()) this.segments.push(this.current);
    this.current = "";
  }

  /** The calls so far, for a reader of the turn while it runs; a listener's failure is not the turn's. */
  private report(): void {
    if (this.onCalls === undefined) return;
    try {
      this.onCalls(
        [...this.calls.values()].map((r) => ({ ...r })),
        () =>
          this.conversation?.newest() ?? { output: new Map(), thoughts: [] },
      );
    } catch {
      // Recording where the time goes must not fail the turn.
    }
  }

  /** What this report says, onto the record of the call. */
  private apply(id: string, record: ToolCallRecord, tool: ToolInfo): void {
    if (tool.kind) record.kind = tool.kind;
    if (tool.title) record.title = tool.title;
    if (tool.status) record.status = tool.status;
    // The first final status is the end: a later update of a finished call does not move it.
    if (FINAL_STATUS.has(tool.status ?? "") && record.endedAt === undefined)
      record.endedAt = this.time();
    // What the call states itself (`rawInput.command`) wins and holds: an update that carries no
    // raw input cannot put `Bash` in place of the command a reader of the running turn watches.
    // A title stands in until then, and a later title replaces an earlier one.
    const stated = statedCommand(tool);
    if (stated !== undefined) this.statedCommands.add(id);
    const command = this.statedCommands.has(id) ? stated : toolCommand(tool);
    if (
      command !== undefined &&
      (record.kind === "execute" || tool.kind === "execute")
    )
      record.command = command;
  }

  /**
   * The call as this report leaves it, and whether anything a reader of the turn while it runs
   * needs changed: the call is new, it wrote something, it has left `pending`, it has just ended,
   * or its command is another one than before —
   * an adapter may report the call under its tool's name and the command it runs only in a later
   * update, and the report of a turn in flight is about that command.
   */
  private touch(id: string, tool: ToolInfo): Touched {
    const known = this.calls.get(id);
    const endedBefore = known?.endedAt;
    const commandBefore = known?.command;
    const waitedBefore = known?.status === "pending";
    // The first report of a call is its start, whatever it was: a call, an update or a request.
    const record: ToolCallRecord = known ?? {
      kind: "other",
      title: "",
      startedAt: this.time(),
    };
    this.apply(id, record, tool);
    if (waitedBefore && record.status === "in_progress")
      record.begunAt ??= this.time();
    this.calls.set(id, record);
    const wrote = this.conversation?.call(id, tool, this.time()) === true;
    const news =
      wrote ||
      known === undefined ||
      (endedBefore === undefined && record.endedAt !== undefined) ||
      commandBefore !== record.command ||
      // A call the agent had only announced has begun: from here on it is running.
      (waitedBefore && record.status !== "pending");
    return { record, news };
  }

  private upsert(id: string, tool: ToolInfo): ToolCallRecord {
    const { record, news } = this.touch(id, tool);
    // One that has just started, wrote or ended and one whose command is known at last move what a
    // reader of the running turn sees; no other update does.
    if (news) this.report();
    return record;
  }

  onUpdate(update: SessionUpdate): void {
    this.hear(update);
    switch (update.sessionUpdate) {
      case "agent_message_chunk": {
        if (update.content.type !== "text") return;
        const id = update.messageId ?? undefined;
        if (
          id !== undefined &&
          this.lastMessageId !== undefined &&
          id !== this.lastMessageId
        )
          this.closeSegment();
        if (id !== undefined) this.lastMessageId = id;
        this.current += update.content.text;
        if (update.content.text.trim() !== "") this.refused = [];
        this.emit?.({
          type: "text",
          sessionKey: this.sessionKey,
          text: update.content.text,
        });
        return;
      }
      case "tool_call":
      case "tool_call_update": {
        this.closeSegment();
        const record = this.upsert(update.toolCallId, update);
        this.emit?.({
          type: "tool-call",
          sessionKey: this.sessionKey,
          toolCallId: update.toolCallId,
          record: { ...record },
        });
        return;
      }
      case "usage_update": {
        if (update.cost) this.reportedCost = update.cost.amount;
        return;
      }
      default:
        return;
    }
  }

  /** The conversation is told of its calls by `touch`: a permission request may be the first of one. */
  private hear(update: SessionUpdate): void {
    if (this.conversation?.hear(update, this.time()) === true) this.report();
  }

  /**
   * Records the policy's answer to a permission request, creating the tool call record if no
   * `tool_call` came first. The answer is on the record **before** a reader of the running turn is
   * told of the call, so a call the policy refused is never published as one that is running
   * (`times-running.ts`).
   */
  recordPermission(
    tool: ToolCallUpdate,
    answer: RecordedAnswer,
  ): ToolCallRecord {
    const { record } = this.touch(tool.toolCallId, tool);
    record.permission = answer.decision;
    record.permissionReason = answer.reason;
    delete record.permissionRule;
    if (answer.rule !== undefined) record.permissionRule = answer.rule;
    if (answer.from !== undefined) record.permissionFrom = answer.from;
    record.permissionAt = this.time();
    if (answer.decision === "denied")
      this.refused.push({
        what: record.command ?? record.title,
        reason: answer.reason,
      });
    this.report();
    return record;
  }

  /** What to send an agent that ended its turn on a refusal; nothing when it wrote anything since. */
  goOn(): string | undefined {
    const refused = this.refused;
    this.refused = [];
    return refused.length === 0 ? undefined : goOnPrompt(refused);
  }

  result(): CollectedTurn {
    this.closeSegment();
    const out: CollectedTurn = {
      text: this.segments.join("\n\n"),
      toolCalls: [...this.calls.values()].map((r) => ({ ...r })),
    };
    if (this.reportedCost !== undefined)
      out.reportedCostUsd = this.reportedCost;
    if (this.conversation) out.conversation = this.conversation.result();
    return out;
  }
}
