import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type {
  AgentDriver,
  EffectiveWorker,
  TurnRequest,
  TurnResult,
} from "../model/types.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type PayloadMap,
  type ScoreTarget,
} from "../exec/events.js";
import { lastResultBlock, resultBlock, type Parsed } from "../exec/protocol.js";
import type { NewTurn, Store } from "../exec/store.js";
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
  /** A scratch directory is created under this folder for the judge's working directory, then removed. */
  scratchDir: string;
  meta?: TurnRequest["meta"];
  /** Called right before each judge turn is asked (`noteJudgeTurnStarted` writes `turn.started`). */
  onTurnStarted?: (attempt: number) => void;
}

/** Runs the judge until it returns a valid label, or gives up after `maxAttempts` re-asks. */
export async function runJudge(request: JudgeRequest): Promise<JudgeOutcome> {
  mkdirSync(request.scratchDir, { recursive: true });
  // A judge is a tool-using agent: give it an empty directory, never a workspace it could change.
  const cwd = mkdtempSync(join(request.scratchDir, "judge-"));
  const turns: JudgeTurn[] = [];
  try {
    let prompt = request.prompt;
    for (let attempt = 1; attempt <= request.maxAttempts + 1; attempt += 1) {
      request.onTurnStarted?.(attempt);
      const result = await request.driver.runTurn({
        taskId: request.taskId,
        kind: "judge",
        worker: request.worker,
        sessionKey: request.sessionKey,
        cwd,
        prompt,
        meta: { ...request.meta, attempt },
      });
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
    rmSync(cwd, { recursive: true, force: true });
  }
}

/**
 * `turn.started` for each judge turn, appended on its own before the judge is asked, as the
 * executor does for every other turn (docs/events.md): a judgement that is still running shows.
 */
export function noteJudgeTurnStarted(
  store: Store,
  input: { taskId: string; sessionKey: string; context: EventContext },
): (attempt: number) => void {
  return (attempt) => {
    const started: PayloadMap["turn.started"] = {
      kind: "judge",
      sessionKey: input.sessionKey,
      attempt,
    };
    store.append(
      input.taskId,
      [newEvent("turn.started", started)],
      input.context,
    );
  };
}

/**
 * Writes a judgement into the task's log: the judge's turns (transcript rows and `turn.completed`),
 * one `score.rejected` per refused answer, then `score.recorded` or `score.failed`. One transaction.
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
    recorded?: Omit<
      PayloadMap["score.recorded"],
      "scorer" | "slug" | "target" | "attempts"
    >;
  },
): void {
  const { outcome } = input;
  const events: NewEvent[] = [];
  store.transaction(() => {
    for (const turn of outcome.turns) {
      const ctx: EventContext =
        turn.result.model !== undefined
          ? { ...input.context, model: turn.result.model }
          : input.context;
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
      events.push(
        newEvent("score.recorded", {
          ...input.id,
          target: input.target,
          attempts: outcome.turns.length,
          ...input.recorded,
        }),
      );
    } else if (!outcome.ok) {
      events.push(
        newEvent("score.failed", {
          ...input.id,
          target: input.target,
          attempts: outcome.turns.length,
          reason: outcome.reason,
        }),
      );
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
