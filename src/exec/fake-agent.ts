import { createHash } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import type {
  AgentDriver,
  Json,
  JsonObject,
  OpenedSession,
  SessionTable,
  ToolCallRecord,
  TurnKind,
  TurnRequest,
  TurnResult,
} from "../model/types.js";
import {
  decidingRule,
  defaultPermissionPolicy,
  type PermissionPolicy,
  type PermissionQuery,
} from "../harness/permissions.js";
import { commandPaths } from "../harness/permissions-paths.js";
import { decideTurnPermission } from "../harness/permissions-turn.js";
import { SimulatedCrash } from "./errors.js";
import { resultBlock } from "./protocol.js";
import { TaskStoppedError } from "./task-stopped.js";

/**
 * A scripted `AgentDriver` for deterministic tests: no model, no network. A script maps each
 * turn request to a reply. Replies should depend only on the request (kind, stage, visit,
 * attempt, gate), never on call order, so a turn issued again after a crash gets the same reply.
 */

export interface FakeReply {
  /** Rendered as the final `ofs-result` block. */
  result?: Json;
  /** Prose before the block. */
  text?: string;
  /** The whole reply text, verbatim (overrides `text` and `result`). */
  raw?: string;
  /** Files to write in the workspace (relative paths); `null` deletes. Applied before replying. */
  files?: Record<string, string | null>;
  /** Simulated tool calls, reported as-is. */
  toolCalls?: ToolCallRecord[];
  /**
   * Tool calls that ask permission, decided like the real driver decides them (the turn's own
   * rules, then `FakeAgentOptions.policy`) and reported after `toolCalls`. Nothing is run.
   */
  asks?: FakeAsk[];
  usage?: TurnResult["usage"];
  /** The windows of its usage limit the agent reports. */
  limits?: TurnResult["limits"];
  /**
   * The reasoning level the agent reports for this turn's session, over the one
   * `FakeAgentOptions.reasoningDefault` gives: a level that changed between two turns.
   */
  reasoning?: TurnResult["reasoning"];
  /** The stop reason the adapter reports. Default `end_turn`. */
  stopReason?: string;
  /** How many of the messages it took it did not go on to read, counted from the last. */
  unreadMessages?: number;
  /** Throw `SimulatedCrash` after applying `files`, as if the process died mid-turn. */
  crash?: boolean;
  /** Wait this long before replying (lets concurrent tasks interleave). */
  delayMs?: number;
}

/** A tool call that asks permission: an ACP tool kind and a workspace path or a command line. */
export interface FakeAsk {
  kind: string;
  path?: string;
  command?: string;
}

export type FakeScript = (turn: TurnRequest) => FakeReply | Promise<FakeReply>;

export interface FakeAgentOptions {
  /** Record sessions here (as the real harness does); `resumed` is true when the key has a record. */
  sessions?: SessionTable;
  /** Adapter name for session records. Default `fake`. */
  adapter?: string;
  /** 1-based call numbers (counted on this instance) at which to crash before replying. */
  crashOnCalls?: number[];
  /** The policy `FakeReply.asks` are decided by. Default: `defaultPermissionPolicy()`. */
  policy?: PermissionPolicy;
  /**
   * The agent's own reasoning level, as a real adapter reports it from its `reasoningVia`
   * option: a turn whose worker sets `harness.reasoningLevel` reports that level as `selected`,
   * any other this one as `default`. Absent: an agent that offers no such option and reports none.
   */
  reasoningDefault?: string;
  /** Report each session it opens through `TurnRequest.onSession`, as the real driver does. */
  reportSessions?: boolean;
}

/** The reasoning level the fake agent reports for a turn, like `reportedReasoning` in `src/harness/session-setup.ts`. */
function fakeReasoning(
  reply: FakeReply,
  request: TurnRequest,
  fallback: string | undefined,
): TurnResult["reasoning"] {
  if (reply.reasoning !== undefined) return reply.reasoning;
  if (fallback === undefined) return undefined;
  const selected = request.worker.harness.reasoningLevel;
  return selected
    ? { level: selected, source: "selected" }
    : { level: fallback, source: "default" };
}

export class FakeAgent implements AgentDriver {
  /** Every request received, in order (including ones that crashed). */
  readonly calls: TurnRequest[] = [];
  private readonly memory = new Map<string, number>();
  /** The session keys whose session this instance has opened (`reportSessions`). */
  private readonly opened = new Set<string>();
  private closed = false;
  private readonly script: FakeScript;
  private readonly options: FakeAgentOptions;

  constructor(script: FakeScript, options: FakeAgentOptions = {}) {
    this.script = script;
    this.options = options;
  }

  async runTurn(request: TurnRequest): Promise<TurnResult> {
    if (this.closed) throw new Error("fake agent is closed");
    this.calls.push(request);
    if (this.options.crashOnCalls?.includes(this.calls.length)) {
      throw new SimulatedCrash(
        `fake agent crashed on call ${this.calls.length}`,
      );
    }
    const sessionId = `fake-${createHash("sha256").update(request.sessionKey).digest("hex").slice(0, 12)}`;
    this.reportSession(request, sessionId);
    const reply = await this.replyTo(request, sessionId);
    if (reply.delayMs) await new Promise((r) => setTimeout(r, reply.delayMs));
    if (reply.files) applyFiles(request.cwd, reply.files);
    if (reply.crash)
      throw new SimulatedCrash(`fake agent crashed in ${describe(request)}`);

    const resumed = this.countTurn(request, sessionId);
    const result: TurnResult = {
      text: replyText(reply),
      resumed,
      toolCalls: [
        ...(reply.toolCalls ?? []),
        ...(reply.asks ?? []).map((a) => this.decide(request, a)),
      ],
      sessionId,
      stopReason: reply.stopReason ?? "end_turn",
    };
    if (reply.usage) result.usage = reply.usage;
    if (reply.unreadMessages) result.unreadMessages = reply.unreadMessages;
    if (reply.limits) result.limits = reply.limits;
    const reasoning = fakeReasoning(
      reply,
      request,
      this.options.reasoningDefault,
    );
    if (reasoning !== undefined) result.reasoning = reasoning;
    return result;
  }

  /** The scripted reply. Of a turn cut by a stop of its task the session is kept, as the real driver does. */
  private async replyTo(
    request: TurnRequest,
    sessionId: string,
  ): Promise<FakeReply> {
    try {
      return await this.script(request);
    } catch (error) {
      if (request.signal?.reason instanceof TaskStoppedError)
        this.keepSession(request, sessionId, 0);
      throw error;
    }
  }

  async close(): Promise<void> {
    this.closed = true;
  }

  /**
   * With `reportSessions`: the first turn of a session key on this instance opens its session
   * (`load` when the session table has it from an earlier process, else `new`) and reports it
   * before the script runs, as `AcpAgentDriver` does, with the level `reasoningDefault` gives.
   */
  private reportSession(request: TurnRequest, sessionId: string): void {
    if (!this.options.reportSessions || this.opened.has(request.sessionKey))
      return;
    this.opened.add(request.sessionKey);
    const known = this.options.sessions?.get(request.sessionKey);
    const opened: OpenedSession = {
      sessionId,
      action: known === undefined ? "new" : "load",
    };
    const level = fakeReasoning({}, request, this.options.reasoningDefault);
    if (level !== undefined) opened.reasoning = level;
    request.onSession?.(opened, true);
  }

  /** One asked tool call, decided as `AcpAgentDriver` decides a permission request. */
  private decide(request: TurnRequest, ask: FakeAsk): ToolCallRecord {
    const query: PermissionQuery = {
      kind: ask.kind,
      title: `${ask.kind} ${ask.command ?? ask.path ?? ""}`.trim(),
      paths: ask.path !== undefined ? [ask.path] : [],
      workspace: request.cwd,
    };
    if (ask.command !== undefined) {
      query.command = ask.command;
      query.paths = commandPaths(ask.command);
    }
    const decision = decideTurnPermission(
      this.options.policy ?? defaultPermissionPolicy(),
      query,
      request,
    );
    const call: ToolCallRecord = {
      kind: ask.kind,
      title: query.title,
      permission: decision.action === "allow" ? "allowed" : "denied",
      permissionReason: decision.reason,
      permissionFrom: decision.from ?? "runtime",
    };
    const rule = decidingRule(decision);
    if (rule !== undefined) call.permissionRule = rule;
    if (ask.command !== undefined) call.command = ask.command;
    return call;
  }

  /** Counts a turn of the request's session; true when the session had turns before (resumed). */
  private countTurn(request: TurnRequest, sessionId: string): boolean {
    const sessions = this.options.sessions;
    if (!sessions) {
      const turns = this.memory.get(request.sessionKey) ?? 0;
      this.memory.set(request.sessionKey, turns + 1);
      return turns > 0;
    }
    const existing = sessions.get(request.sessionKey);
    this.keepSession(request, sessionId, 1);
    return existing !== undefined;
  }

  /** Records the session with `more` turns than it had. */
  private keepSession(
    request: TurnRequest,
    sessionId: string,
    more: number,
  ): void {
    const { sessions, adapter = "fake" } = this.options;
    const { sessionKey, cwd } = request;
    const turns = (sessions?.get(sessionKey)?.turns ?? 0) + more;
    sessions?.put({ sessionKey, adapter, sessionId, cwd, turns });
  }
}

/** The reply's text: `raw` verbatim, else the prose and the `ofs-result` block. */
function replyText(reply: FakeReply): string {
  return (
    reply.raw ??
    [
      reply.text,
      reply.result !== undefined ? resultBlock(reply.result) : undefined,
    ]
      .filter(Boolean)
      .join("\n\n")
  );
}

function applyFiles(cwd: string, files: Record<string, string | null>): void {
  for (const [path, content] of Object.entries(files)) {
    const target = resolve(cwd, path);
    const rel = relative(cwd, target);
    if (rel === "" || rel.startsWith("..") || isAbsolute(rel))
      throw new Error(`fake agent: ${path} is outside the workspace`);
    if (content === null) {
      rmSync(target, { force: true });
    } else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, content);
    }
  }
}

function describe(r: TurnRequest): string {
  const m = r.meta;
  return [
    r.kind,
    m.stage,
    m.gate && `gate ${m.gate}`,
    m.visit && `visit ${m.visit}`,
    m.attempt && `attempt ${m.attempt}`,
  ]
    .filter(Boolean)
    .join(" ");
}

// ---------------------------------------------------------------------------
// Reply helpers
// ---------------------------------------------------------------------------

export const reply = {
  done: (
    outputs: JsonObject = {},
    extra: Omit<FakeReply, "result"> = {},
  ): FakeReply => ({
    ...extra,
    result: { status: "done", outputs },
  }),
  needsGate: (
    gate: string,
    question: string,
    extra: Omit<FakeReply, "result"> = {},
  ): FakeReply => ({
    ...extra,
    result: { status: "needs_gate", gate, question },
  }),
  edge: (index: number, reason = "scripted"): FakeReply => ({
    result: { edge: index, reason },
  }),
  gate: (open: boolean, reason = "scripted"): FakeReply => ({
    result: { open, reason },
  }),
  raw: (text: string): FakeReply => ({ raw: text }),
};

// ---------------------------------------------------------------------------
// Table scripts
// ---------------------------------------------------------------------------

export interface FakeRule {
  kind?: TurnKind;
  stage?: string;
  /** For `gate` turns: the gate decided; for `stage` turns: the gate just answered. */
  gate?: string;
  visit?: number;
  attempt?: number;
  worker?: string;
  /** Matches the start of a scope (edge turn without a stage) when true. */
  start?: boolean;
  reply: FakeReply | ((turn: TurnRequest) => FakeReply);
}

/** Whether every condition the rule sets holds for the turn. */
function ruleMatches(rule: FakeRule, turn: TurnRequest): boolean {
  if (rule.kind !== undefined && rule.kind !== turn.kind) return false;
  if (rule.stage !== undefined && rule.stage !== turn.meta.stage) return false;
  if (rule.gate !== undefined && rule.gate !== turn.meta.gate) return false;
  if (rule.visit !== undefined && rule.visit !== turn.meta.visit) return false;
  if (rule.attempt !== undefined && rule.attempt !== turn.meta.attempt)
    return false;
  if (rule.worker !== undefined && rule.worker !== turn.worker.id) return false;
  return (
    rule.start === undefined || rule.start === (turn.meta.stage === undefined)
  );
}

/** A script from rules; the first rule that matches wins. An unmatched turn is an error. */
export function scriptTable(rules: FakeRule[]): FakeScript {
  return (turn) => {
    for (const rule of rules) {
      if (!ruleMatches(rule, turn)) continue;
      return typeof rule.reply === "function" ? rule.reply(turn) : rule.reply;
    }
    throw new Error(
      `fake agent: no scripted reply for ${describe(turn)} (scope ${turn.meta.scope ?? "?"})`,
    );
  };
}
