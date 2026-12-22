/**
 * Gate answers as the log records them: the choice, the person's exact words, `by`, `channel`
 * and whether the answer was typed in an interactive terminal.
 *
 * The gate table of a state store keeps every one of these but `interactive`, which only the
 * `gate.answered` event carries. A reader that must say whether a person answered (decision 86)
 * folds these events instead of reading the table alone.
 */
import { actorIn, noteActor, type Actor } from "../exec/actor.js";
import type { NumbersEvent } from "./facts.js";
import { fieldsOf, flagOf, textOf } from "./payload.js";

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
  /** The kind of answerer: `human` for a person, `delegate` for a delegate of one. */
  by?: string;
  channel?: string;
  /** Whether the answer was typed in an interactive terminal; absent when the log does not say. */
  interactive?: boolean;
  /** The delegate that answered, when `by` is `delegate` (docs/cli.md). */
  delegate?: string;
  /** Who answered (docs/events.md, "Who caused an event"); absent when the log does not say. */
  actor?: Actor;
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
  const payload = fieldsOf(event.payload);
  const gateId = textOf(payload["gateId"]);
  if (gateId === undefined) return answers;
  const fact: GateAnswerFact = {
    gateId,
    taskId: event.taskId ?? "",
    at: event.time,
  };
  for (const key of ["choice", "text", "by", "channel", "delegate"] as const) {
    const value = textOf(payload[key]);
    if (value !== undefined) fact[key] = value;
  }
  const interactive = flagOf(payload["interactive"]);
  if (interactive !== undefined) fact.interactive = interactive;
  noteActor(fact, actorIn(payload["actor"]));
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
 * or operator, is never counted as a person's; nor is one the log says nothing about. An answer a
 * **delegate** gave for a person is not a person's either, whatever terminal it came from
 * (334): the delegate is an agent acting on a standing word. The control room's `actor()`
 * (ui/src/format.ts) says the same thing in words for the page, for the three fields it takes, and
 * a test there holds the two to agree.
 */
export function isPersonAction(who: {
  by?: unknown;
  channel?: unknown;
  interactive?: unknown;
  delegate?: unknown;
}): boolean {
  if (textOf(who.delegate) !== undefined) return false;
  if (who.interactive !== true) return false;
  const by = textOf(who.by) ?? "unknown";
  const channel = textOf(who.channel) ?? "unknown";
  return !SCRIPTED_CHANNEL.test(channel) && !SCRIPTED_BY.test(by);
}
