/**
 * The answers an edge condition on a gate reads (`x-ofs.when: { gate }`, docs/execution.md).
 *
 * The value is taken from the task's event log and from nothing else: the `gate.answered` event
 * is the authoritative record of a person's answer (decision 254), so neither the gate's row in
 * the `gates` table nor any file an agent can write can change which edge is taken. The log also
 * says which visit an answer belongs to: an answer counts only while the stage it was given in is
 * the one that is running, so a gate that did not open in this visit gives no value, exactly as
 * an output a stage did not write gives none.
 *
 * Here too is what "back" is for an edge that follows a gate's answer (`isBehind`,
 * `declaredRework`): the one rule the `kickback` mark of `edge.chosen` and
 * `ofs answer --criteria` share.
 *
 * And here are the texts of the answers that led the task to a stage (`wordsBefore`): what the
 * next prompt of that stage's worker says of them, and whose they are. They too are read from the
 * log, so nothing else is recorded for it. So are the answers every later review of the task is
 * told (`answersForReview`).
 */
import { isObject } from "../load/json.js";
import type { Gate, Stage } from "../model/types.js";
import { actorText } from "./actor.js";
import { answererText, APPROVAL_BY } from "./answerer.js";
import type { EventOf, EventType, OfsEvent, PayloadMap } from "./events.js";
import type { GateRecord } from "./store.js";
import type { VisitLimitAnswer } from "./visit-limit-types.js";

/** The event types `lastGateChoices` reads; `store.eventsOf` is given this list. */
export const GATE_CHOICE_EVENTS = [
  "stage.started",
  "gate.opened",
  "gate.answered",
  "task.reopened",
] as const satisfies readonly EventType[];

/** The choice of the last answer to each gate, by stage and then by gate name. */
export type GateChoices = ReadonlyMap<string, ReadonlyMap<string, string>>;

/** Where a gate that opened belongs: the stage whose gate it is, and the gate's name. */
interface OpenedGate {
  stage: string;
  gate: string;
}

/**
 * The choice of the last answer to each gate of each stage, counting only the answers given
 * since that stage last started, and none of a stage a new round of the task runs again. An answer without a choice (a gate that takes free text) holds
 * no value and is not recorded.
 */
export function lastGateChoices(events: readonly OfsEvent[]): GateChoices {
  const opened = new Map<string, OpenedGate>();
  const choices = new Map<string, Map<string, string>>();
  for (const event of events) {
    if (event.type === "stage.started") {
      // A new visit of the stage: its gates have not been answered in it yet.
      if (event.stage !== undefined) choices.delete(event.stage);
    } else if (event.type === "task.reopened") {
      for (const stage of event.payload.again) choices.delete(stage);
    } else if (event.type === "gate.opened") {
      if (event.stage !== undefined)
        opened.set(event.payload.gateId, {
          stage: event.stage,
          gate: event.payload.gate,
        });
    } else if (event.type === "gate.answered") {
      const where = opened.get(event.payload.gateId);
      const choice = event.payload.choice;
      if (where === undefined || choice === undefined) continue;
      const stage = choices.get(where.stage) ?? new Map<string, string>();
      stage.set(where.gate, choice);
      choices.set(where.stage, stage);
    }
  }
  return choices;
}

/**
 * Whether the gate opens only when an agent asks for it in the middle of its work
 * (`x-ofs.openIf: requested`, docs/execution.md): it is passed over when its stage is done, so it
 * puts nobody between the stage and what follows.
 */
export function onlyOnRequest(gate: Gate): boolean {
  const x = gate.ext["x-ofs"];
  return isObject(x) && x["openIf"] === "requested";
}

/** Whether the list `key` in the `x-ofs` of the stage's gate names `choice`. */
function listsAnswer(
  key: "rework" | "cancel",
  stage: Stage,
  gate: string,
  choice: string | undefined,
): boolean {
  const x = stage.gates.find((g) => g.name === gate)?.ext["x-ofs"];
  const answers = isObject(x) ? x[key] : undefined;
  return Array.isArray(answers) && answers.includes(choice ?? null);
}

/**
 * Whether the gate's stage declares `choice` as an answer that sends the task back to work
 * (`x-ofs.rework` on the gate, docs/execution.md), wherever its edge leads.
 */
export function declaredRework(
  stage: Stage,
  gate: string,
  choice: string | undefined,
): boolean {
  return listsAnswer("rework", stage, gate, choice);
}

/**
 * Whether the gate's stage declares `choice` as an answer that cancels the task (`x-ofs.cancel`
 * on the gate, docs/execution.md): no edge is followed and no agent gets another turn.
 */
export function declaredCancel(
  stage: Stage,
  gate: string,
  choice: string | undefined,
): boolean {
  return listsAnswer("cancel", stage, gate, choice);
}

/**
 * The `task.cancelled` payload when the answer of `gate` cancels the task; undefined for any other
 * answer. `answers` are the task's `gate.answered` events. The reason holds the answer, who gave
 * it and its text, and the question of an agent that asked in the middle of its work.
 */
export function cancelledAt(
  stage: Stage,
  gate: GateRecord,
  answers: readonly EventOf<"gate.answered">[],
): PayloadMap["task.cancelled"] | undefined {
  if (!declaredCancel(stage, gate.gate, gate.choice)) return undefined;
  const answer = answers.findLast((e) => e.payload.gateId === gate.id)?.payload;
  const by = gate.answeredBy ?? "human";
  const said = gate.text === undefined ? "" : `: ${gate.text}`;
  const asked =
    gate.mode === "requested" ? `\nThe question was: ${gate.prompt}` : "";
  const cancelled: PayloadMap["task.cancelled"] = {
    reason: `gate ${gate.gate} of stage ${stage.name} was answered ${gate.choice} by ${answererText(by, gate.delegate)}${said}${asked}`,
    by,
    channel: gate.channel ?? "api",
  };
  if (answer?.interactive !== undefined)
    cancelled.interactive = answer.interactive;
  if (answer?.actor !== undefined) cancelled.actor = answer.actor;
  return cancelled;
}

/** A stage's start, as `isBehind` reads it; `store.eventsOf(task, STAGE_START_EVENTS)` fits. */
export const STAGE_START_EVENTS = [
  "stage.started",
] as const satisfies readonly EventType[];

/**
 * Whether `target` is behind `from` in the task's own history: a stage the task entered first no
 * later than `from`, so that an edge to it sends the work back to be done again. A stage the task
 * has been in is not behind for that alone: one first entered after `from` is the next step,
 * taken once more (an answer that tries a failed landing again), and counting it as a send-back
 * would call every such retry a round of rework (1003). `started` is the task's
 * `stage.started` events in log order, which every stage writes on every entry, a command stage
 * and a scope included.
 */
export function isBehind(
  started: readonly { stage?: string }[],
  from: string,
  target: string,
): boolean {
  if (target === "end") return false;
  if (target === from) return true;
  for (const event of started) {
    // `from` came first: whatever `target` is, the task had not been in it before.
    if (event.stage === from) return false;
    if (event.stage === target) return true;
  }
  return false;
}

/** An answer that carries a text, and who gave it, in words. */
export interface GateWords {
  stage: string;
  gate: string;
  choice?: string;
  text: string;
  by: string;
}

/** The event types `wordsBefore` reads; `store.eventsOf` is given this list. */
export const GATE_WORDS_EVENTS = [
  "stage.started",
  "gate.opened",
  "gate.answered",
  "gate.reopened",
  "task.reopened",
] as const satisfies readonly EventType[];

const STOP: VisitLimitAnswer = "stop";

/** Who gave an answer, in words, as its event names them. */
function whoAnswered({
  by,
  delegate,
  actor,
}: PayloadMap["gate.answered"]): string {
  return actor === undefined ? answererText(by, delegate) : actorText(actor);
}

function wordsOf(
  answer: EventOf<"gate.answered">,
  opened: EventOf<"gate.opened"> | undefined,
): GateWords | undefined {
  const { gate, choice, text } = answer.payload;
  if (text === undefined || opened?.stage === undefined) return undefined;
  const { mode } = opened.payload;
  // The agent that asked in the middle of its work has the answer in its own conversation, a review
  // gets it from `answersForReview`, and `stop` at a visit limit sends the task to no stage.
  if (mode === "requested" || (mode === "limit" && choice === STOP))
    return undefined;
  const words: GateWords = {
    stage: opened.stage,
    gate,
    text,
    by: whoAnswered(answer.payload),
  };
  if (choice !== undefined) words.choice = choice;
  return words;
}

/** An answer at a gate of the task, as a review is told it. */
export interface AnswerForReview {
  gateId: string;
  stage: string;
  gate: string;
  /** What an agent asked in the middle of its work, in its words; absent at any other gate. */
  question?: string;
  choice?: string;
  /** Absent when the answer had none, or a blank one. */
  text?: string;
  by: string;
  /** Time of the answer. */
  at: string;
}

/** One answer as a review is told it; undefined for one that has nothing to say to it. */
function forReview(
  answered: EventOf<"gate.answered">,
  opened: EventOf<"gate.opened"> | undefined,
): AnswerForReview | undefined {
  const { gateId, gate, choice, text = "", by } = answered.payload;
  if (opened?.stage === undefined || by === APPROVAL_BY) return undefined;
  const { mode, question, prompt } = opened.payload;
  const asked = mode === "requested";
  const said = text.trim() !== "";
  if (!asked && !said) return undefined;
  const { stage } = opened;
  const who = whoAnswered(answered.payload);
  const answer: AnswerForReview = {
    gateId,
    stage,
    gate,
    by: who,
    at: answered.time,
  };
  // In a log older than 542 the prompt is the gate's declared one.
  if (asked) answer.question = question ?? prompt;
  if (choice !== undefined) answer.choice = choice;
  if (said) answer.text = text;
  return answer;
}

/**
 * The answers at the task's gates that a review is told, oldest first: each one with a text, and
 * each to what an agent asked in the middle of its work. All of them and not only those since the
 * last review, because a reviewer remembers no earlier one. What a person or a delegate said
 * counts; an answer an earlier approval gave (`APPROVAL_BY`) says nothing of its own. An answer
 * that cancels the task is followed by no stage, so no prompt holds one. An answer whose gate
 * opened again does not count until it is answered anew.
 */
export function answersForReview(
  events: readonly OfsEvent[],
): AnswerForReview[] {
  const opened = new Map<string, EventOf<"gate.opened">>();
  const answers = new Map<string, AnswerForReview>();
  for (const event of events) {
    if (event.type === "gate.opened") {
      opened.set(event.payload.gateId, event);
    } else if (event.type === "gate.reopened") {
      answers.delete(event.payload.gateId);
    } else if (event.type === "gate.answered") {
      const { gateId } = event.payload;
      const answer = forReview(event, opened.get(gateId));
      // Set anew, so that an answer to a gate that opened again stands at its own time.
      answers.delete(gateId);
      if (answer !== undefined) answers.set(gateId, answer);
    }
  }
  return [...answers.values()];
}

/**
 * The answers with a text given since the last stage without nested stages started: those that
 * sent the task to the stage it enters now (none, when a new round began there), or, with `entry`, to that visit of a stage. A gate
 * that opened again counts with its newest answer only.
 */
export function wordsBefore(
  events: readonly OfsEvent[],
  entry?: { stage: string; visit: number },
): GateWords[] {
  const opened = new Map<string, EventOf<"gate.opened">>();
  const words = new Map<string, GateWords>();
  for (const event of events) {
    if (event.type === "stage.started") {
      const { kind, visit } = event.payload;
      if (event.stage === entry?.stage && visit === entry?.visit) break;
      if (kind === "leaf") words.clear();
    } else if (event.type === "task.reopened") {
      words.clear();
    } else if (event.type === "gate.opened") {
      opened.set(event.payload.gateId, event);
      words.delete(`${event.stage}/${event.payload.gate}`);
    } else if (event.type === "gate.reopened") {
      words.delete(`${event.stage}/${event.payload.gate}`);
    } else if (event.type === "gate.answered") {
      const said = wordsOf(event, opened.get(event.payload.gateId));
      if (said) words.set(`${said.stage}/${said.gate}`, said);
    }
  }
  return [...words.values()];
}
