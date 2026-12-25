import { z } from "zod";
import { lastResultBlock } from "../exec/protocol.js";
import type { TurnRecord } from "../exec/store.js";
import type { JudgeResult, TrialRecord, TrialWork } from "./report.js";
import type { FinalRepoState } from "./trial-workspace.js";

/**
 * A trial whose turns did no work because the provider or the configuration refused is an error
 * of the configuration, not a failed attempt of the task (SPEC §5.8 says nothing about it; see
 * `docs/measure.md`, "A configuration that could not run", and decision 93).
 *
 * Only signals the adapter gives are used, never the prose of a reply:
 * - the turn made no tool call and its reply holds no `ofs-result` block, and nothing changed in
 *   the workspace, so there is nothing to measure;
 * - plus, per trial, an adapter error on every turn: a stop reason that is not a normal end of a
 *   turn, or a reply that is one JSON document with a top-level `error` (the provider's error,
 *   passed through); or, per configuration, every trial of every task like that and ended at once.
 */

/** Mean agent turn duration under which a turn that did nothing counts as "ended at once". */
export const FAST_TURN_MS = 15_000;

/** What the agent's turns of one trial did. Recorded for every trial that ran. */
export function trialWork(
  turns: readonly TurnRecord[],
  repos: readonly FinalRepoState[],
  durationMs: number | undefined,
): TrialWork {
  const agent = turns.filter((t) => t.kind !== "judge");
  const signals: string[] = [];
  for (const turn of agent) {
    const signal = errorSignal(turn);
    if (signal !== undefined) signals.push(signal);
  }
  const work: TrialWork = {
    turns: agent.length,
    toolCalls: agent.reduce((n, t) => n + t.toolCalls.length, 0),
    result: agent.some((t) => lastResultBlock(t.text).ok),
    changed: repos.some((r) => r.changed),
    signals,
  };
  if (durationMs !== undefined && agent.length > 0)
    work.meanTurnMs = durationMs / agent.length;
  return work;
}

/**
 * The stop reasons of the protocol for a turn the agent itself ended: the model answered, even
 * when it was cut short or stopped. A turn that ends this way and does nothing is a bad answer,
 * not a provider that refused, so it stays a failure.
 */
const TURN_ENDED = new Set([
  "end_turn",
  "max_tokens",
  "max_turn_requests",
  "cancelled",
]);

/** The adapter's own signal that a turn carried an error instead of an answer. */
function errorSignal(
  turn: Pick<TurnRecord, "text" | "stopReason">,
): string | undefined {
  const payload = errorPayload(turn.text);
  if (payload !== undefined)
    return `the reply was a provider error: ${payload}`;
  // `refusal` and anything the adapter invents (`error`, `api_error`, ...) mean no answer was given.
  if (turn.stopReason !== undefined && !TURN_ENDED.has(turn.stopReason))
    return `stop reason ${turn.stopReason}`;
  return undefined;
}

/**
 * The whole reply is one JSON document with a top-level `error`: the adapter passed the
 * provider's error through instead of an answer. Prose is never read.
 */
function errorPayload(text: string): string | undefined {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return undefined;
  }
  const reply = ErrorReply.safeParse(parsed);
  if (!reply.success) return undefined;
  const { error } = reply.data;
  return error === undefined || error === null ? undefined : short(error);
}

/**
 * A reply that is a JSON object; its `error`, when present and not null, as text: a string as it
 * is, any other value as JSON.
 */
const ErrorReply = z.object({
  error: z
    .union([
      z.string(),
      z.unknown().transform((value) => JSON.stringify(value)),
    ])
    .nullish(),
});

function short(text: string, limit = 200): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length <= limit ? one : `${one.slice(0, limit)}...`;
}

/** The agent produced nothing measurable: no tool call, no result block, an unchanged workspace. */
function didNothing(work: TrialWork | undefined): work is TrialWork {
  return (
    work !== undefined &&
    work.turns > 0 &&
    work.toolCalls === 0 &&
    !work.result &&
    !work.changed
  );
}

/** The turns ended at once, as a provider error does, instead of taking a model's time. */
function atOnce(work: TrialWork): boolean {
  return work.meanTurnMs !== undefined && work.meanTurnMs < FAST_TURN_MS;
}

/** Why this trial alone did not run: the adapter reported an error on every turn and nothing was done. */
export function providerError(work: TrialWork | undefined): string | undefined {
  if (!didNothing(work) || work.signals.length < work.turns) return undefined;
  return `the agent did no work and the adapter reported an error on every turn (${short(unique(work.signals).join("; "), 300)})`;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

/** The reason a whole configuration did not run: every trial of every task did nothing, at once. */
const CONFIGURATION_REASON =
  "no trial of this configuration made a tool call, returned a result or changed anything, and every turn ended at once: the configuration did not run (check the model id and the agent's sign-in)";

/**
 * Turns the trials of a configuration that never ran into errors that did not run, so they stay
 * out of the pass rates. A configuration where one trial did real work keeps its failures.
 * Gives the trials it changed.
 */
export function markNotRun(records: TrialRecord[]): TrialRecord[] {
  const changed: TrialRecord[] = [];
  const names = unique(records.map((r) => r.configuration));
  for (const name of names) {
    // Trials whose run finished and whose turns were counted; a trial already marked here or in
    // the trial itself has `ran: false`, and one that broke outside the run has no `work`.
    const measured = records.filter(
      (r) => r.configuration === name && r.ran && r.work !== undefined,
    );
    if (measured.length === 0) continue;
    const configurationFailed = measured.every(
      (r) => didNothing(r.work) && atOnce(r.work),
    );
    for (const record of measured) {
      // Stopped at its time limit: that is why it failed, whatever its turns did.
      if (record.timedOut === true) continue;
      const reason =
        providerError(record.work) ??
        (configurationFailed ? CONFIGURATION_REASON : undefined);
      if (reason === undefined) continue;
      recordNotRun(record, reason);
      changed.push(record);
    }
  }
  return changed;
}

/** Records a trial that ran but measured nothing as an error that did not run. */
export function recordNotRun(record: TrialRecord, reason: string): void {
  record.outcome = "error";
  record.ran = false;
  record.reason = reason;
  record.errors.push(reason);
  // Whatever the checks or the judge said is about a workspace the agent never touched.
  const judge: JudgeResult = {
    validated: false,
    notRun: "the trial did not run",
  };
  if (record.judge.usage) judge.usage = record.judge.usage;
  record.judge = judge;
}
