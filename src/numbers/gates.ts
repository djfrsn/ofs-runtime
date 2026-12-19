/**
 * Gate answers as the log records them: the choice, the person's exact words, `by`, `channel`
 * and whether the answer was typed in an interactive terminal.
 *
 * The gate table of a state store keeps every one of these but `interactive`, which only the
 * `gate.answered` event carries. A reader that must say whether a person answered (decision 86)
 * folds these events instead of reading the table alone.
 */
import type { NumbersEvent } from "./facts.js";

/** Event types `foldGateAnswer` reads. Readers may fetch only these. */
export const GATE_ANSWER_EVENT_TYPES: readonly string[] = ["gate.answered"];

export interface GateAnswerFact {
  gateId: string;
  taskId: string;
  /** Time of the `gate.answered` event. */
  at: string;
  /** The answer chosen, when the gate restricted the answers. */
  choice?: string;
  /** The exact words of the answer. */
  text?: string;
  by?: string;
  channel?: string;
  /** Whether the answer was typed in an interactive terminal; absent when the log does not say. */
  interactive?: boolean;
}

function field(payload: unknown, key: string): unknown {
  return typeof payload === "object" && payload !== null
    ? (payload as Record<string, unknown>)[key]
    : undefined;
}

function text(payload: unknown, key: string): string | undefined {
  const value = field(payload, key);
  return typeof value === "string" ? value : undefined;
}

/**
 * Folds one event into `answers`, keyed by gate id. Anything but `gate.answered` is skipped, as
 * is an event without a gate id. Events must come in log order: a later answer to the same gate
 * replaces an earlier one.
 */
export function foldGateAnswer(
  answers: Map<string, GateAnswerFact>,
  event: NumbersEvent,
): Map<string, GateAnswerFact> {
  if (event.type !== "gate.answered") return answers;
  const gateId = text(event.payload, "gateId");
  if (gateId === undefined) return answers;
  const fact: GateAnswerFact = {
    gateId,
    taskId: event.taskId ?? "",
    at: event.time,
  };
  for (const key of ["choice", "text", "by", "channel"] as const) {
    const value = text(event.payload, key);
    if (value !== undefined) fact[key] = value;
  }
  const interactive = field(event.payload, "interactive");
  if (typeof interactive === "boolean") fact.interactive = interactive;
  answers.set(gateId, fact);
  return answers;
}

/** Every gate answer of a log, keyed by gate id. */
export function gateAnswers(
  events: readonly NumbersEvent[],
): Map<string, GateAnswerFact> {
  const answers = new Map<string, GateAnswerFact>();
  for (const event of events) foldGateAnswer(answers, event);
  return answers;
}

/**
 * A `by` or `channel` that names a script, a test, CI or a bot rather than a person. Both are
 * read as words separated by `-`, `_` or a space, so `ci-runner`, `bot-api` and `release bot`
 * count as much as `ci` and `bot` do, while `cli` and `latest` are left alone.
 */
const SCRIPTED_CHANNEL = /(^|[-_ ])(script|test|benchmark|ci|bot)([-_ ]|$)/i;
const SCRIPTED_BY = /(^|[-_ ])(script|test|bot|benchmark|operator)([-_ ]|$)/i;

/**
 * Whether a recorded human action (a gate answer, a cancel, a retry) was a person's at a terminal
 * (decision 86). An action recorded as non-interactive, or from a script, test, CI or bot channel
 * or operator, is never counted as a person's; nor is one the log says nothing about. The control
 * room's `actor()` (src/ui/web/format.ts) says the same thing in words for the page.
 */
export function isPersonAction(who: {
  by?: unknown;
  channel?: unknown;
  interactive?: unknown;
}): boolean {
  if (who.interactive !== true) return false;
  const by = typeof who.by === "string" ? who.by : "unknown";
  const channel = typeof who.channel === "string" ? who.channel : "unknown";
  return !SCRIPTED_CHANNEL.test(channel) && !SCRIPTED_BY.test(by);
}
