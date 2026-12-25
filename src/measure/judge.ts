import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type {
  AgentDriver,
  EffectiveWorker,
  TurnRequest,
  TurnResult,
} from "../model/types.js";
import { LOCAL_PLACE } from "../model/place.js";
import { noteActor, type Actor } from "../exec/actor.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type PayloadMap,
  type ScoreTarget,
} from "../exec/events.js";
import { lastResultBlock, resultBlock, type Parsed } from "../exec/protocol.js";
import type { NewTurn, Store } from "../exec/store.js";
import { reportedContext, sessionConfigured } from "../exec/turn-cost.js";
import { describeError } from "../harness/errors.js";
import type { UsageTotals } from "./report.js";
import type { ScorerLabel } from "./scorers.js";

/**
 * The LLM judge: one `judge` turn on a synthetic judge worker, answered with an `ofs-result`
 * block `{ "label": "...", "reason": "..." }`. A label the judge was not given is rejected and
 * the judge is asked again in the same conversation, at most `maxAttempts` more times.
 */

interface JudgeVerdict {
  label: string;
  reason: string;
}

/**
 * The fields of a judge's `ofs-result` object: `label` trimmed, absent when it is not a non-empty
 * string; `reason` empty when it is not a string.
 */
const JudgeReplyBlock = z.object({
  label: z.string().trim().min(1).optional().catch(undefined),
  reason: z.string().catch(""),
});

function parseJudgeReply(
  text: string,
  labels: readonly string[],
): Parsed<JudgeVerdict> {
  const block = lastResultBlock(text);
  if (!block.ok) return block;
  const reply = JudgeReplyBlock.safeParse(block.value);
  if (!reply.success)
    return { ok: false, error: "the ofs-result block must be a JSON object" };
  const { label, reason } = reply.data;
  if (label === undefined) return { ok: false, error: '"label" is missing' };
  if (!labels.includes(label)) {
    return {
      ok: false,
      error: `"${label}" is not one of the labels (${labels.join(", ")})`,
    };
  }
  return { ok: true, value: { label, reason } };
}

export function judgePrompt(input: {
  title: string;
  rubric: string;
  labels: ScorerLabel[];
  evidence: string;
}): string {
  return [
    `# ${input.title}`,
    "",
    "## Rubric",
    input.rubric.trim(),
    "",
    "## Labels",
    ...input.labels.map(
      (l) =>
        `- \`${l.value}\` (score ${l.score})${l.description ? `: ${l.description.trim()}` : ""}`,
    ),
    "",
    "## Evidence",
    input.evidence.trim(),
    "",
    "## Result protocol",
    "Choose exactly one label from the list. End your reply with one fenced block in this form:",
    resultBlock({
      label: "<one of the labels>",
      reason: "<one or two sentences>",
    }),
  ].join("\n");
}

interface JudgeTurn {
  attempt: number;
  prompt: string;
  result: TurnResult;
  /** Why the answer was not accepted. */
  rejected?: string;
}

export type JudgeOutcome =
  | { ok: true; verdict: JudgeVerdict; turns: JudgeTurn[] }
  | { ok: false; reason: string; turns: JudgeTurn[] };

export interface JudgeRequest {
  driver: AgentDriver;
  worker: EffectiveWorker;
  /** The task the evidence is about (also the turn's `taskId`). */
  taskId: string;
  /** Unique per judgement: a real driver resumes by key, and a re-score must not see an earlier verdict. */
  sessionKey: string;
  prompt: string;
  labels: string[];
  /** Re-asks after an invalid answer. */
  maxAttempts: number;
  /** Without a `cwd`, an empty directory is created under this folder for the judge, then removed. */
  scratchDir: string;
  /** The judge works in this folder instead, which the caller made and removes. */
  cwd?: string | undefined;
  meta?: TurnRequest["meta"];
  /** Limits and abort signal of each turn; without them the driver's own defaults hold. */
  limits?: TurnRequest["limits"] | undefined;
  signal?: AbortSignal | undefined;
  /** Called right before each judge turn is asked (`noteJudgeTurnStarted` writes `turn.started`). */
  onTurnStarted?: (attempt: number) => void;
  /** Called as the judge's session opens (`noteJudgeSession` writes `session.configured`). */
  onSession?: TurnRequest["onSession"];
  /**
   * Called when a judge turn throws after earlier ones returned, before the error goes on, with
   * those turns as a failed outcome: the caller records them, so what they said, cost and ran at
   * is not lost with the error (decision 408).
   */
  onLost?: (outcome: Extract<JudgeOutcome, { ok: false }>) => void;
}

/** One judge turn; when it throws, the turns that returned before it are handed to `onLost`. */
async function judgeTurn(
  request: JudgeRequest,
  turn: { attempt: number; prompt: string; cwd: string },
  earlier: JudgeTurn[],
): Promise<TurnResult> {
  const { attempt, prompt, cwd } = turn;
  const asked: TurnRequest = {
    taskId: request.taskId,
    kind: "judge",
    worker: request.worker,
    sessionKey: request.sessionKey,
    cwd,
    prompt,
    meta: { ...request.meta, attempt },
  };
  if (request.onSession) asked.onSession = request.onSession;
  if (request.limits) asked.limits = request.limits;
  if (request.signal) asked.signal = request.signal;
  try {
    return await request.driver.runTurn(asked);
  } catch (error) {
    if (earlier.length > 0)
      request.onLost?.({
        ok: false,
        reason: `judge turn ${attempt} failed: ${describeError(error)}`,
        turns: earlier,
      });
    throw error;
  }
}

/** Runs the judge until it returns a valid label, or gives up after `maxAttempts` re-asks. */
export async function runJudge(request: JudgeRequest): Promise<JudgeOutcome> {
  mkdirSync(request.scratchDir, { recursive: true });
  // A judge is a tool-using agent: give it an empty directory, never a workspace it could change.
  const cwd = request.cwd ?? mkdtempSync(join(request.scratchDir, "judge-"));
  const turns: JudgeTurn[] = [];
  try {
    let prompt = request.prompt;
    for (let attempt = 1; attempt <= request.maxAttempts + 1; attempt += 1) {
      request.onTurnStarted?.(attempt);
      const result = await judgeTurn(request, { attempt, prompt, cwd }, turns);
      const parsed = parseJudgeReply(result.text, request.labels);
      if (parsed.ok) {
        turns.push({ attempt, prompt, result });
        return { ok: true, verdict: parsed.value, turns };
      }
      turns.push({ attempt, prompt, result, rejected: parsed.error });
      prompt = [
        `Your answer was not accepted: ${parsed.error}.`,
        `Answer again with exactly one of: ${request.labels.map((l) => `\`${l}\``).join(", ")}, in an ofs-result block:`,
        resultBlock({
          label: "<one of the labels>",
          reason: "<one or two sentences>",
        }),
      ].join("\n");
    }
    const last = turns[turns.length - 1]?.rejected ?? "no answer";
    return {
      ok: false,
      reason: `no valid label after ${turns.length} judge turns: ${last}`,
      turns,
    };
  } finally {
    if (request.cwd === undefined)
      rmSync(cwd, { recursive: true, force: true });
  }
}

/**
 * `turn.started` for each judge turn, appended on its own before the judge is asked, as the
 * executor does for every other turn (docs/events.md): a judgement that is still running shows.
 */
export function noteJudgeTurnStarted(
  store: Store,
  input: {
    taskId: string;
    sessionKey: string;
    context: EventContext;
    /** The stage visit the turn belongs to, for a judge asked while the task runs. */
    visit?: number | undefined;
  },
): (attempt: number) => void {
  return (attempt) => {
    const started: PayloadMap["turn.started"] = {
      kind: "judge",
      sessionKey: input.sessionKey,
      attempt,
      place: LOCAL_PLACE,
    };
    if (input.visit !== undefined) started.visit = input.visit;
    store.append(
      input.taskId,
      [newEvent("turn.started", started)],
      input.context,
    );
  };
}

/**
 * `session.configured` for the judge's session, appended on its own as the session opens, as the
 * executor does for every other turn: what the judge's agent reported for it stays in the record
 * when the judgement then fails (decision 405).
 */
export function noteJudgeSession(
  store: Store,
  input: { taskId: string; sessionKey: string; context: EventContext },
): NonNullable<TurnRequest["onSession"]> {
  return (opened, configured) => {
    const turn = { kind: "judge" as const, sessionKey: input.sessionKey };
    const event = sessionConfigured(turn, opened, configured);
    store.append(input.taskId, [event], reportedContext(input.context, opened));
  };
}

/** What `recordJudgement` itself writes into the event of a judgement that gave a label. */
type Written = "scorer" | "slug" | "target" | "attempts" | "actor";

/**
 * Writes a judgement into the task's log: the judge's turns (transcript rows and `turn.completed`),
 * one `score.rejected` per refused answer, then `score.recorded`, `score.repeated` or
 * `score.failed`. One transaction.
 */
export function recordJudgement(
  store: Store,
  input: {
    taskId: string;
    sessionKey: string;
    context: EventContext;
    /** `scorer` is the scorer's name. */
    id: { scorer: string; slug: string };
    target: ScoreTarget;
    outcome: JudgeOutcome;
    recorded?: Omit<PayloadMap["score.recorded"], Written>;
    /** In the place of `recorded`, for a judge asked a second time (`ofs score repeat`). */
    repeated?: Omit<PayloadMap["score.repeated"], Written>;
    /** The run of `ofs score repeat` the judgement belongs to, for one that gives no label. */
    run?: string | undefined;
    /** Who asked for the score (`ofs score`, `ofs bench`). */
    actor: Actor | undefined;
  },
): void {
  const { outcome } = input;
  const events: NewEvent[] = [];
  store.transaction(() => {
    for (const turn of outcome.turns) {
      const ctx = reportedContext(input.context, turn.result);
      const row: NewTurn = {
        taskId: input.taskId,
        sessionKey: input.sessionKey,
        kind: "judge",
        prompt: turn.prompt,
        text: turn.result.text,
        toolCalls: turn.result.toolCalls,
        resumed: turn.result.resumed,
        attempt: turn.attempt,
      };
      if (turn.result.sessionId !== undefined)
        row.sessionId = turn.result.sessionId;
      if (turn.result.usage) row.usage = turn.result.usage;
      if (turn.result.stopReason !== undefined)
        row.stopReason = turn.result.stopReason;
      store.insertTurn(row);
      const completed: PayloadMap["turn.completed"] = {
        kind: "judge",
        sessionKey: input.sessionKey,
        attempt: turn.attempt,
        prompt: store.putText(turn.prompt),
        reply: store.putText(turn.result.text),
        toolCalls: turn.result.toolCalls.length,
      };
      if (turn.result.usage) completed.usage = turn.result.usage;
      if (turn.result.stopReason !== undefined)
        completed.stopReason = turn.result.stopReason;
      events.push(newEvent("turn.completed", completed, ctx));
      if (turn.rejected !== undefined) {
        events.push(
          newEvent(
            "score.rejected",
            {
              ...input.id,
              target: input.target,
              attempt: turn.attempt,
              reason: turn.rejected,
            },
            ctx,
          ),
        );
      }
    }
    if (outcome.ok && input.recorded) {
      const scored: PayloadMap["score.recorded"] = {
        ...input.id,
        target: input.target,
        attempts: outcome.turns.length,
        ...input.recorded,
      };
      noteActor(scored, input.actor);
      events.push(newEvent("score.recorded", scored));
    } else if (outcome.ok && input.repeated) {
      const again: PayloadMap["score.repeated"] = {
        ...input.id,
        target: input.target,
        attempts: outcome.turns.length,
        ...input.repeated,
      };
      noteActor(again, input.actor);
      events.push(newEvent("score.repeated", again));
    } else if (!outcome.ok) {
      const failed: PayloadMap["score.failed"] = {
        ...input.id,
        target: input.target,
        attempts: outcome.turns.length,
        reason: outcome.reason,
      };
      if (input.run !== undefined) failed.run = input.run;
      noteActor(failed, input.actor);
      events.push(newEvent("score.failed", failed));
    }
    store.append(input.taskId, events, input.context);
  });
}

/** Sum of the usage the judge's turns reported. */
export function judgeUsage(outcome: JudgeOutcome): UsageTotals {
  const total: UsageTotals = {};
  for (const t of outcome.turns) {
    const u = t.result.usage;
    if (!u) continue;
    if (u.inputTokens !== undefined)
      total.inputTokens = (total.inputTokens ?? 0) + u.inputTokens;
    if (u.outputTokens !== undefined)
      total.outputTokens = (total.outputTokens ?? 0) + u.outputTokens;
    if (u.costUsd !== undefined)
      total.costUsd = (total.costUsd ?? 0) + u.costUsd;
  }
  return total;
}
