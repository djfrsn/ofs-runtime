/**
 * Step 3 of a policy: the votes. Each is one turn of the scorer's judge in a conversation of its
 * own; every one of them must say `no-person`, and the first that does not ends the asking.
 *
 * The turns are asked one after another, never at the same time: a task has at most one turn in
 * flight, which is what every reader of `turn.started` relies on (`src/numbers/facts.ts`).
 */
import { createHash } from "node:crypto";
import { join } from "node:path";
import { NoAgentError } from "../exec/attended.js";
import { isSimulatedCrash } from "../exec/errors.js";
import {
  newEvent,
  type EventContext,
  type NewEvent,
  type PayloadMap,
} from "../exec/events.js";
import { shortId } from "../exec/ids.js";
import type { NewTurn, Store } from "../exec/store.js";
import { reportedContext } from "../exec/turn-cost.js";
import { describeError } from "../harness/errors.js";
import {
  judgePrompt,
  noteJudgeSession,
  noteJudgeTurnStarted,
  runJudge,
  type JudgeRequest,
} from "../measure/judge.js";
import { judgeWorker, type EffectiveScorer } from "../measure/scorers.js";
import { agentLimitOf } from "../model/agent-limit.js";
import { turnCutOf } from "../model/turn-cut.js";
import type {
  AgentDriver,
  EffectiveWorker,
  TurnLimits,
  TurnResult,
} from "../model/types.js";
import { DEFAULT_HARNESS_TYPE } from "../resolve/effective.js";
import { autonomyEvidence } from "./evidence.js";
import type { Policy } from "./policy.js";
import type { Undecided } from "./steps.js";
import type {
  AutonomyDecision,
  AutonomyResult,
  AutonomyVote,
} from "./types.js";

/** The labels a policy's scorer has (`check.ts` holds it to exactly these). */
const AUTONOMY_LABELS: readonly AutonomyResult[] = ["no-person", "person"];

interface VoteAsk {
  store: Store;
  driver: AgentDriver;
  taskId: string;
  request: string;
  policy: Policy;
  look: Undecided;
  /** The machine's default adapter (a scorer names a model and no adapter); the built-in one without it. */
  harnessType: string | undefined;
  /** Throws `NoAgentError` when the judge's agent may not work on the task; absent when every one may. */
  mayAsk?: ((worker: EffectiveWorker) => void) | undefined;
  /** The gate and its stage's visit when it is opening now; absent when a past one is replayed. */
  opening?: { gate: string; visit: number; context: EventContext };
  limits?: TurnLimits | undefined;
  signal?: AbortSignal | undefined;
}

export interface Votes {
  decided: AutonomyDecision;
  result: AutonomyResult;
  votes: AutonomyVote[];
}

type JudgeSetup = VoteAsk & {
  scorer: EffectiveScorer;
  model: string;
  prompt: string;
  promptDigest: string;
};

/** The label among the two a policy knows; undefined for any other text. */
function autonomyLabel(label: string): AutonomyResult | undefined {
  return AUTONOMY_LABELS.find((known) => known === label);
}

/**
 * The votes the log holds for this very question, given by a run that stopped before the gate
 * opened. Votes before the gate's last assessment belong to an earlier opening.
 */
function givenVotes(ask: JudgeSetup): AutonomyVote[] {
  const { opening } = ask;
  if (opening === undefined) return [];
  const events = ask.store.eventsOf(ask.taskId, [
    "autonomy.voted",
    "autonomy.assessed",
  ]);
  const last = events.findLastIndex(
    (e) => e.type === "autonomy.assessed" && e.payload.gate === opening.gate,
  );
  return events.slice(last + 1).flatMap((e) => {
    if (
      e.type !== "autonomy.voted" ||
      e.payload.gate !== opening.gate ||
      e.payload.visit !== opening.visit ||
      e.payload.promptDigest !== ask.promptDigest
    )
      return [];
    const { vote, sessionKey, label, reason } = e.payload;
    const given: AutonomyVote = { vote, sessionKey, reason };
    if (label !== undefined) given.label = label;
    return [given];
  });
}

/** Why a turn that threw gave no vote, in one line. */
function turnFailure(error: unknown): string {
  if (error instanceof NoAgentError)
    return `no judge was asked: ${error.message}`;
  const cut = error instanceof Error ? turnCutOf(error) : undefined;
  return cut === undefined
    ? `the judge's turn failed: ${describeError(error)}`
    : `the judge's turn was cut at its ${cut.limit} limit of ${cut.limitSeconds} s`;
}

/** The turn's transcript row and its `turn.completed`, as every other turn leaves them. */
function recordTurn(
  ask: JudgeSetup,
  sessionKey: string,
  result: TurnResult,
  durationMs: number,
  context: EventContext,
): NewEvent {
  const { store, taskId, prompt, opening } = ask;
  const row: NewTurn = {
    taskId,
    sessionKey,
    kind: "judge",
    attempt: 1,
    prompt,
    text: result.text,
    toolCalls: result.toolCalls,
    resumed: result.resumed,
  };
  const completed: PayloadMap["turn.completed"] = {
    kind: "judge",
    sessionKey,
    attempt: 1,
    prompt: store.putText(prompt),
    reply: store.putText(result.text),
    toolCalls: result.toolCalls.length,
    durationMs,
  };
  if (opening !== undefined) {
    // The visit says that the turn was asked while the task ran (`src/exec/times.ts`).
    completed.visit = opening.visit;
    row.visit = opening.visit;
    row.gate = opening.gate;
    if (context.stage !== undefined) row.stage = context.stage;
  }
  if (result.sessionId !== undefined) row.sessionId = result.sessionId;
  if (result.usage) {
    row.usage = result.usage;
    completed.usage = result.usage;
  }
  if (result.limits !== undefined) completed.limits = result.limits;
  if (result.stopReason !== undefined) {
    row.stopReason = result.stopReason;
    completed.stopReason = result.stopReason;
  }
  store.insertTurn(row);
  return newEvent(
    "turn.completed",
    completed,
    reportedContext(context, result),
  );
}

/** What one judge turn said, and the turn when it returned. */
interface Answer {
  label?: AutonomyResult;
  reason: string;
  result?: TurnResult;
}

/** A failure that is no answer: a crash, and, while the gate is opening, a limit the task waits for. */
const endsTheStep = ({ opening }: JudgeSetup, error: unknown): boolean =>
  isSimulatedCrash(error) ||
  (opening !== undefined && agentLimitOf(error) !== undefined);

/** Runs the judge if it may work on the task; one that is not asked leaves no `turn.started`. */
async function runAllowed(
  { mayAsk }: JudgeSetup,
  request: JudgeRequest,
): ReturnType<typeof runJudge> {
  mayAsk?.(request.worker);
  return runJudge(request);
}

/** One judge turn; an abort and what ends the step go on as they are, any other failure is an answer without a label. */
async function askJudge(
  ask: JudgeSetup,
  request: JudgeRequest,
): Promise<Answer> {
  let outcome: Awaited<ReturnType<typeof runJudge>>;
  try {
    outcome = await runAllowed(ask, request);
  } catch (error) {
    if (ask.signal?.aborted === true) throw ask.signal.reason;
    if (endsTheStep(ask, error)) throw error;
    return { reason: turnFailure(error) };
  }
  if (ask.signal?.aborted === true) throw ask.signal.reason;
  const result = outcome.turns[0]?.result;
  const answer: Answer = {
    reason: outcome.ok ? outcome.verdict.reason : outcome.reason,
  };
  if (result !== undefined) answer.result = result;
  const stopped = result?.stopReason ?? "end_turn";
  // A turn that did not end by itself may have been stopped before the judge was done.
  if (stopped !== "end_turn")
    answer.reason = `the judge's turn did not end by itself (${stopped})`;
  else if (outcome.ok) {
    const label = autonomyLabel(outcome.verdict.label);
    if (label !== undefined) answer.label = label;
  }
  return answer;
}

/** Asks for one vote in a new conversation and writes it down before the next one is asked. */
async function castVote(ask: JudgeSetup, vote: number): Promise<AutonomyVote> {
  const { store, taskId, scorer, opening } = ask;
  const worker = judgeWorker({
    id: `scorer:${scorer.slug}`,
    model: ask.model,
    harnessType: ask.harnessType ?? DEFAULT_HARNESS_TYPE,
    secrets: scorer.secrets,
    mcpServers: scorer.mcpServers,
  });
  if (scorer.runner !== undefined) worker.runner = scorer.runner;
  const context: EventContext = {
    ...(opening?.context ?? { runId: `${taskId}/autonomy` }),
    worker: worker.id,
    adapter: worker.harness.type,
    model: worker.harness.model,
  };
  const sessionKey = `${taskId}:autonomy:${scorer.slug}:${vote}:${shortId("j")}`;
  const at = { taskId, sessionKey, context };
  const request: JudgeRequest = {
    driver: ask.driver,
    worker,
    taskId,
    sessionKey,
    prompt: ask.prompt,
    labels: [...AUTONOMY_LABELS],
    // An answer that is not valid is a vote for a person; the judge is not asked to correct it.
    maxAttempts: 0,
    scratchDir: join(store.paths.dir, "judge"),
    onTurnStarted: noteJudgeTurnStarted(store, {
      ...at,
      visit: opening?.visit,
    }),
    onSession: noteJudgeSession(store, at),
    signal: ask.signal,
    limits: ask.limits,
  };
  if (opening !== undefined)
    request.meta = { gate: opening.gate, visit: opening.visit };
  const began = Date.now();
  const { label, reason, result } = await askJudge(ask, request);
  const durationMs = Date.now() - began;
  const cast: AutonomyVote = { vote, sessionKey, reason };
  if (label !== undefined) cast.label = label;
  store.transaction(() => {
    const events: NewEvent[] = [];
    if (result !== undefined)
      events.push(recordTurn(ask, sessionKey, result, durationMs, context));
    if (opening !== undefined)
      events.push(
        newEvent("autonomy.voted", {
          ...cast,
          gate: opening.gate,
          visit: opening.visit,
          promptDigest: ask.promptDigest,
        }),
      );
    if (events.length > 0) store.append(taskId, events, context);
  });
  return cast;
}

/** Asks for the policy's votes; `no-person` only when every one of them says so. */
export async function judgeVotes(ask: VoteAsk): Promise<Votes> {
  const { policy, look } = ask;
  const { scorer } = policy;
  if (scorer?.model === undefined)
    return {
      result: "person",
      votes: [],
      decided: {
        step: "judge",
        rule: "no-judge",
        reason:
          scorer === undefined
            ? `the factory has no scorer ${policy.judge}`
            : `scorer ${scorer.name} has no model`,
      },
    };
  const prompt = judgePrompt({
    title: `May this change go on without a person: ${scorer.name}`,
    rubric: scorer.rubric,
    labels: scorer.labels,
    evidence: autonomyEvidence({
      request: ask.request,
      facts: look.facts,
      diff: look.diff,
    }),
  });
  const setup: JudgeSetup = {
    ...ask,
    scorer,
    model: scorer.model,
    prompt,
    promptDigest: createHash("sha256").update(prompt).digest("hex"),
  };
  const votes = givenVotes(setup);
  while (
    votes.length < policy.votes &&
    votes.every((v) => v.label === "no-person")
  )
    votes.push(await castVote(setup, votes.length + 1));
  const against = votes.find((v) => v.label !== "no-person");
  if (against !== undefined)
    return {
      result: "person",
      votes,
      decided: {
        step: "judge",
        rule: `vote ${against.vote}`,
        reason: against.reason,
      },
    };
  return {
    result: "no-person",
    votes,
    decided: {
      step: "judge",
      rule: "all votes",
      reason: `${votes.length} of ${votes.length} votes say no-person`,
    },
  };
}
