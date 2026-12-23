/**
 * Answers a gate as a delegate: an agent that answers for a person, under a name the person
 * declared in the machine config (`delegates`, docs/config.md) with the gates it may answer
 * (`ofs answer <gate> <choice> --as <delegate>`, docs/cli.md).
 *
 * This is **not** the human channel. A delegate's answer may come from a coding agent's shell and
 * from a terminal nobody sits at, so none of the guards of `human.ts` runs here. What does run:
 * the command is refused inside an agent session the runtime itself started (a worker of a task
 * never answers a gate), the machine must declare the delegate, one of that delegate's rules must
 * cover this gate, the choice must be one the rule allows, and the gate must not declare
 * `x-ofs.answeredBy: person`.
 *
 * Like the human channel, these checks stop a well-behaved agent and accidents; they are not a
 * security boundary against a process of the same OS user, which can claim any name (docs/cli.md).
 * The record is what they produce: `gate.answered` says `by: "delegate"`, the delegate's name and
 * the rule that allowed it, so the log says who answered instead of only free text.
 *
 * Only the CLI and the acting folder of the control room's server (`src/app/server/act/`) import
 * this module: neither `api.ts` nor `src/mcp` reaches it (tests check both), so no agent-facing
 * interface can answer a gate as a delegate either. The checks themselves are in
 * `delegate-rule.ts`, which a reader may ask too.
 */
import {
  answerGate as writeAnswer,
  carryCriteria,
  type AnswerCriteria,
  type GateAnswerInput,
} from "../exec/gates.js";
import { DELEGATE_BY } from "../exec/answerer.js";
import type { Actor } from "../exec/actor.js";
import { delegateActor } from "./actor.js";
import {
  allowedChoice,
  delegateRuleAt,
  placeOf,
  ruleRecord,
} from "./delegate-rule.js";
import {
  gateSummary,
  locateGate,
  storedLabels,
  type GateSummary,
} from "./records.js";
import type { Runtime } from "./runtime.js";

export {
  coveringRuleOf,
  DelegateError,
  placeOf,
  refuseInsideAgentSession,
  ruleRecord,
} from "./delegate-rule.js";

/** Who answered, as the CLI knows it: the delegate's name and the terminal the command ran in. */
export interface DelegateActor {
  delegate: string;
  /** Where from. Default `cli`. */
  channel?: string;
  /** The way in the event's actor names. Default `cli`; the control room's server gives its own. */
  via?: Actor["via"];
  /** Whether the command ran in an interactive terminal; recorded in the event. */
  interactive?: boolean;
}

/**
 * Records a delegate's answer to an open gate. The task continues on its next run, exactly as it
 * does after a person's answer (decision 254: it leaves the gate on the event in the log).
 */
export function answerGateAsDelegate(
  runtime: Runtime,
  gateId: string,
  answer: Pick<GateAnswerInput, "choice" | "text" | "to"> & AnswerCriteria,
  actor: DelegateActor,
): GateSummary {
  const at = locateGate(runtime, gateId);
  const { entry, gate, store } = at;
  const rule = allowedChoice(
    delegateRuleAt(runtime, at, actor.delegate),
    placeOf(entry, gate),
    actor.delegate,
    answer.choice?.trim() || undefined,
  );
  const input: Parameters<typeof writeAnswer>[2] = {
    channel: actor.channel ?? "cli",
    delegate: actor.delegate,
    rule: ruleRecord(rule),
    actor: delegateActor(actor.delegate, actor.via),
  };
  if (actor.interactive !== undefined) input.interactive = actor.interactive;
  if (answer.choice !== undefined) input.choice = answer.choice;
  if (answer.text !== undefined) input.text = answer.text;
  // Passed on to be refused there: only a person says how far a task runs (`targetRefusal`).
  if (answer.to !== undefined) input.to = answer.to;
  carryCriteria(input, answer);
  const answered = writeAnswer(store, gateId, input, DELEGATE_BY);
  // The answer names the task's ticket key beside its id, as every other reader does (403).
  return gateSummary(
    entry,
    answered,
    store.now(),
    storedLabels(store, answered.taskId),
  );
}
