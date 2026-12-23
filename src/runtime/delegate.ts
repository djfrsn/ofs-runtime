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
 * Only the CLI imports this module: neither `api.ts` nor `src/mcp` reaches it (tests check both),
 * so no agent-facing interface can answer a gate as a delegate either.
 */
import {
  answerGate as writeAnswer,
  carryCriteria,
  type AnswerCriteria,
  type GateAnswerInput,
} from "../exec/gates.js";
import { DELEGATE_BY } from "../exec/answerer.js";
import type { DelegateRulePayload } from "../exec/events.js";
import type { GateRecord, Store } from "../exec/store.js";
import { AGENT_SESSION_MARKER } from "../harness/env.js";
import type { RegisteredFactory } from "../registry/config.js";
import {
  coveringRule,
  placeText,
  type DelegateRule,
  type GatePlace,
} from "../registry/delegates.js";
import { delegateActor } from "./actor.js";
import {
  gateSummary,
  locateGate,
  storedLabels,
  type GateSummary,
} from "./records.js";
import type { Runtime } from "./runtime.js";

/** A delegate's answer that is refused, with the one sentence that says why. Exit code 2. */
export class DelegateError extends Error {}

/** Whether an environment variable is present and not empty. */
const isSet = (value: string | undefined): boolean =>
  value !== undefined && value !== "";

/** Who answered, as the CLI knows it: the delegate's name and the terminal the command ran in. */
export interface DelegateActor {
  delegate: string;
  /** Where from. Default `cli`. */
  channel?: string;
  /** Whether the command ran in an interactive terminal; recorded in the event. */
  interactive?: boolean;
}

/**
 * Whether the gate declares `x-ofs.answeredBy: person`. Read from the `gate.opened` event of the
 * task's log, which carries the gate as it was declared when it opened: a gate answered today is
 * the gate the worker presented, whatever the factory's files say now.
 */
function personOnly(store: Store, gate: GateRecord): boolean {
  return store
    .eventsOf(gate.taskId, ["gate.opened"])
    .some(
      (event) =>
        event.payload.gateId === gate.id &&
        event.payload.answeredBy === "person",
    );
}

/**
 * The rule of `delegate` that covers this gate, or the sentence that refuses it. `action` is what
 * the delegate was asked to do, for the refusal (`answer a gate`, `note a gate`). What the rule's
 * `answers` allow is not looked at here: an answer is checked against them, a note is not
 * (decision 392).
 */
export function coveringRuleOf(
  runtime: Runtime,
  place: GatePlace,
  delegate: string,
  action: string,
): DelegateRule {
  const mapping = runtime.config().delegates?.[delegate];
  if (mapping === undefined) {
    throw new DelegateError(
      `refusing to ${action} as ${delegate}: this machine declares no delegate ${JSON.stringify(delegate)} (declare it under \`delegates\` in config.yaml, see docs/config.md).`,
    );
  }
  const rule = coveringRule(mapping, place);
  if (rule === undefined) {
    throw new DelegateError(
      `refusing to ${action} as ${delegate}: no rule of this delegate covers ${placeText(place)}.`,
    );
  }
  return rule;
}

/** The rule of `delegate` that allows `choice` at this gate, or the sentence that refuses it. */
function allowingRule(
  runtime: Runtime,
  place: GatePlace,
  actor: DelegateActor,
  choice: string | undefined,
): DelegateRule {
  const { delegate } = actor;
  const rule = coveringRuleOf(runtime, place, delegate, "answer a gate");
  if (
    rule.answers !== undefined &&
    (choice === undefined || !rule.answers.includes(choice))
  ) {
    throw new DelegateError(
      `refusing to answer a gate as ${delegate}: its rule for ${placeText(place)} allows only ${rule.answers.join(", ")}${choice === undefined ? "" : ` (got ${JSON.stringify(choice)})`}.`,
    );
  }
  return rule;
}

/** The rule as it is written into the event: the fields the person declared, and no others. */
export function ruleRecord(rule: DelegateRule): DelegateRulePayload {
  const out: DelegateRulePayload = { factory: rule.factory, gate: rule.gate };
  if (rule.stage !== undefined) out.stage = rule.stage;
  if (rule.answers !== undefined) out.answers = [...rule.answers];
  return out;
}

/** Where the gate is, by the names a rule may use. */
export function placeOf(entry: RegisteredFactory, gate: GateRecord): GatePlace {
  return {
    factoryId: entry.id,
    factoryName: entry.name,
    stage: gate.stage,
    gate: gate.gate,
  };
}

/**
 * A worker of a task never answers a gate and never notes one, delegate or not: the runtime marks
 * every agent process it starts, and a command of such a process is refused whether the marker
 * reaches this command through the runtime's environment or through this process's own. `action`
 * is what was asked, and `why` the half-sentence that says what a worker never does.
 */
export function refuseInsideAgentSession(
  runtime: Runtime,
  delegate: string,
  action = "answer a gate",
  why = "a worker of a task never answers a gate",
): void {
  if (
    !isSet(process.env[AGENT_SESSION_MARKER]) &&
    !isSet(runtime.env[AGENT_SESSION_MARKER])
  )
    return;
  throw new DelegateError(
    `refusing to ${action} as ${delegate}: this command runs inside an agent session (${AGENT_SESSION_MARKER} is set), and ${why}.`,
  );
}

/**
 * Records a delegate's answer to an open gate. The task continues on its next run, exactly as it
 * does after a person's answer (decision 254: it leaves the gate on the event in the log).
 */
export function answerGateAsDelegate(
  runtime: Runtime,
  gateId: string,
  answer: Pick<GateAnswerInput, "choice" | "text"> & AnswerCriteria,
  actor: DelegateActor,
): GateSummary {
  refuseInsideAgentSession(runtime, actor.delegate);
  const { entry, gate, store } = locateGate(runtime, gateId);
  if (personOnly(store, gate)) {
    throw new DelegateError(
      `refusing to answer a gate as ${actor.delegate}: gate ${gate.gate} of stage ${gate.stage} declares \`x-ofs.answeredBy: person\`, so only a person may answer it.`,
    );
  }
  const rule = allowingRule(
    runtime,
    placeOf(entry, gate),
    actor,
    answer.choice?.trim() || undefined,
  );
  const input: Parameters<typeof writeAnswer>[2] = {
    channel: actor.channel ?? "cli",
    delegate: actor.delegate,
    rule: ruleRecord(rule),
    actor: delegateActor(actor.delegate),
  };
  if (actor.interactive !== undefined) input.interactive = actor.interactive;
  if (answer.choice !== undefined) input.choice = answer.choice;
  if (answer.text !== undefined) input.text = answer.text;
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
