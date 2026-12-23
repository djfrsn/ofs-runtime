/**
 * An answered gate as the Inbox and the page of a task show it: what was answered and who answered
 * it. In a file of its own, because both `inbox.ts` and `task.ts` give it.
 */
import { noteActor } from "../../../exec/actor.js";
import { answererText } from "../../../exec/answerer.js";
import type { GateRecord, Store } from "../../../exec/store.js";
import type { GateAnswerFact } from "../../../numbers/gates.js";
import type { RegisteredFactory } from "../../../registry/config.js";
import { type GateSummary, gateSummary } from "../../../runtime/records.js";
import type { AnsweredGateView } from "../api-types.js";
import { titleOf, type UiContext } from "../context.js";

/**
 * An answered gate: what was answered and who answered it. The gate table holds the answer, `by`,
 * the `delegate` when one answered, and `channel`; `interactive` is only in the `gate.answered`
 * event, which the factory's index folds (decision 90). The page decides from the three whether a
 * person answered; `answerer` is who answered in words (`foreman-bot (delegate)`, 333).
 */
export function answeredView(
  ctx: UiContext,
  entry: RegisteredFactory,
  store: Store,
  record: GateRecord,
): AnsweredGateView {
  const index = ctx.index(entry);
  const gate = gateSummary(entry, record, ctx.now(), index.task(record.taskId));
  const fact = index.gateAnswers.get(gate.id);
  const view: AnsweredGateView = {
    factory: gate.factory,
    id: gate.id,
    taskId: gate.taskId,
    taskTitle: titleOf(store.getTask(gate.taskId)?.request ?? ""),
    stage: gate.stage,
    gate: gate.gate,
    question: gate.question,
    expectedOutputs: gate.expectedOutputs,
    openedAt: gate.openedAt,
  };
  if (gate.ticket !== undefined) view.ticket = gate.ticket;
  if (gate.name !== undefined) view.name = gate.name;
  addAnswer(view, gate, record, fact);
  return view;
}

/** The answer of `gate` and who gave it, from the gate table first and the log where it has none. */
function addAnswer(
  view: AnsweredGateView,
  gate: GateSummary,
  record: GateRecord,
  fact: GateAnswerFact | undefined,
): void {
  if (gate.answers !== undefined) view.answers = gate.answers;
  const answeredAt = gate.answeredAt ?? fact?.at;
  if (answeredAt !== undefined) view.answeredAt = answeredAt;
  if (gate.choice !== undefined) view.choice = gate.choice;
  if (gate.text !== undefined) view.text = gate.text;
  const channel = record.channel ?? fact?.channel;
  if (channel !== undefined) view.channel = channel;
  if (fact?.interactive !== undefined) view.interactive = fact.interactive;
  addAnswerer(view, gate, fact);
}

/** Who answered: the kind, the delegate's name when one answered, and the two in words. */
function addAnswerer(
  view: AnsweredGateView,
  gate: GateSummary,
  fact: GateAnswerFact | undefined,
): void {
  const by = gate.answeredBy ?? fact?.by;
  const delegate = gate.delegate ?? fact?.delegate;
  if (delegate !== undefined) view.delegate = delegate;
  noteActor(view, fact?.actor);
  if (by === undefined) return;
  view.by = by;
  view.answerer = answererText(by, delegate);
}
