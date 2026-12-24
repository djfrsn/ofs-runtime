/**
 * `x-ofs.atVisitLimit`: a stage that reaches its visit limit opens a gate for a person instead of
 * failing the task (docs/execution.md). This module reads the setting, says in words what the
 * person sees at the gate, and turns the answer into what the runtime does next. No model turn is
 * made to open the gate: everything here is built from the task's own log and position.
 */
import { z } from "zod";
import type { Json, Stage } from "../model/types.js";
import { ConfigError, xofs } from "./config.js";
import type { EventType, OfsEvent, PayloadMap } from "./events.js";
import {
  VISIT_LIMIT_ANSWERS,
  VISIT_LIMIT_GATE,
  type PendingLimitEdge,
  type VisitLimitAnswer,
} from "./visit-limit-types.js";

/** A YAML mapping: not a list, a scalar or null (as `config.ts` reads one). */
const Mapping = z.record(z.string(), z.unknown());

/** `x-ofs.atVisitLimit` of a stage, as the executor reads it. */
export interface VisitLimitSettings {
  /** `true`: the gate opens instead of the task failing. `false` (the default): it fails. */
  gate: boolean;
  /** `x-ofs.atVisitLimit.accept`: the forward edge the answer `accept` takes. */
  accept?: string;
}

/** What the runtime does after the gate was answered. */
export type VisitLimitAction =
  | {
      kind: "edge";
      /** The stage, or `end`, the edge now goes to. */
      to: string;
      answer: VisitLimitAnswer;
      /** `again`: one more round, which the limited stage starts (`inExtraRound`). */
      again: boolean;
    }
  | { kind: "stop" };

/** The `n`th, in words: `1st`, `2nd`, `5th`. */
function ordinal(n: number): string {
  const s =
    n % 100 >= 11 && n % 100 <= 13
      ? "th"
      : (["th", "st", "nd", "rd"][n % 10] ?? "th");
  return `${n}${s}`;
}

/**
 * `x-ofs.atVisitLimit` of a stage. `ofs validate` refuses a `gate: true` without an `accept`
 * target and an `accept` target the limited stage's scope does not hold; this reader still
 * refuses to guess at a value that reaches the executor.
 */
export function atVisitLimit(stage: Stage): VisitLimitSettings {
  const where = `stage ${stage.name}`;
  const value: Json | undefined = xofs(stage.ext, where)["atVisitLimit"];
  if (value === undefined || value === null) return { gate: false };
  const given = Mapping.safeParse(value);
  if (!given.success) {
    throw new ConfigError(
      `${where}: x-ofs.atVisitLimit must be a mapping of gate and accept`,
    );
  }
  const gate = z.boolean().safeParse(given.data["gate"]);
  if (!gate.success)
    throw new ConfigError(
      `${where}: x-ofs.atVisitLimit.gate must be a boolean`,
    );
  const accept = z.string().min(1).safeParse(given.data["accept"]);
  if (gate.data && !accept.success) {
    throw new ConfigError(
      `${where}: x-ofs.atVisitLimit.gate needs an accept target (a stage of the same scope, or end)`,
    );
  }
  return accept.success
    ? { gate: gate.data, accept: accept.data }
    : { gate: gate.data };
}

/** The visit limit of a stage, in the words the task fails with and the gate shows. */
export function visitLimitReason(
  stage: string,
  visit: number,
  maxVisits: number,
  afterGate = false,
): string {
  const reason = `stage ${stage} would be entered a ${ordinal(visit)} time (maxVisits ${maxVisits})`;
  return afterGate ? `${reason} after the ${VISIT_LIMIT_GATE} gate` : reason;
}

/** Who or what chose the edge that was about to be taken, in one sentence for the person. */
function chosenBy(pending: PendingLimitEdge, worker: string): string {
  const { choice, options } = pending;
  if (choice.how === "code")
    return `by the runtime: it is the only edge after ${pending.from}`;
  if (choice.how === "model") {
    const reason = choice.reason === undefined ? "" : `: ${choice.reason}`;
    return `by ${worker}, edge ${choice.choice ?? "?"} of ${options.length}${reason}`;
  }
  const condition = choice.condition;
  if (condition === undefined)
    return "by the runtime: no condition of the edge list held, so the edge that carries none was taken";
  const read =
    condition.gate === undefined
      ? `the output ${condition.of}.${condition.output ?? "?"}`
      : `the answer to gate ${condition.of}/${condition.gate}`;
  const saw =
    condition.digest === undefined
      ? JSON.stringify(condition.value)
      : `sha256 ${condition.digest.slice(0, 12)} (${condition.length} characters)`;
  return `by the runtime: ${read} is ${saw}`;
}

/** What the person is asked at the gate: the limit, the edge, and what each answer does. */
function visitLimitPrompt(pending: PendingLimitEdge, worker: string): string {
  const { to, from, visit, maxVisits, accept } = pending;
  return [
    `Stage ${to} has reached its visit limit: the task may enter it ${maxVisits} time(s), and the edge below would be its ${ordinal(visit)}. This gate was opened by the runtime, with no turn of any agent.`,
    "",
    `The edge that was about to be taken: ${from} -> ${to}, chosen ${chosenBy(pending, worker)}.`,
    "",
    `The outputs of ${from}, as they are in the task's log, are shown with this gate.`,
    "",
    "What each answer does:",
    `- accept: the task goes on as if ${from} had chosen the forward edge of ${to}, ${from} -> ${accept}.`,
    `- again: one more round. ${to} is entered one more time, and until the task is back at ${to} or has left its loop, each other stage may be entered once past its own limit too. The limit stays ${maxVisits}, so reaching it again opens this gate again.`,
    "- stop: the task fails, with the reason it fails with when no gate is declared.",
  ].join("\n");
}

/** The `gate.opened` payload of the gate the runtime opens at a stage's visit limit. */
export function visitLimitGate(
  gateId: string,
  pending: PendingLimitEdge,
  worker: string,
  presented: string,
): PayloadMap["gate.opened"] {
  return {
    gateId,
    gate: VISIT_LIMIT_GATE,
    mode: "limit",
    prompt: visitLimitPrompt(pending, worker),
    expectedOutputs: `One of ${VISIT_LIMIT_ANSWERS.join(", ")}.`,
    answers: [...VISIT_LIMIT_ANSWERS],
    presented,
    visitLimit: pending,
  };
}

/**
 * What the answer asks the runtime to do. Undefined for a choice the gate does not declare, which
 * `answerGate` refuses: the executor then fails the task rather than guessing.
 */
export function visitLimitAction(
  pending: PendingLimitEdge,
  choice: string | undefined,
): VisitLimitAction | undefined {
  if (choice === "stop") return { kind: "stop" };
  if (choice === "accept")
    return { kind: "edge", to: pending.accept, answer: "accept", again: false };
  if (choice === "again")
    return { kind: "edge", to: pending.to, answer: "again", again: true };
  return undefined;
}

/** The event types `inExtraRound` reads; `store.eventsOf` is given this list. */
export const ROUND_EVENTS = [
  "edge.chosen",
  "gate.opened",
  "stage.started",
] as const satisfies readonly EventType[];

/**
 * The round the last `again` allowed, while the task has not come back to its stage: one more
 * round of the loop that stage is in, read from the task's log.
 */
interface Round {
  /** The stage the `again` was given for. */
  limited: string;
  /** The stages entered since. */
  entered: Set<string>;
}

function openRound(events: readonly OfsEvent[]): Round | undefined {
  let round: Round | undefined;
  for (const event of events) {
    if (event.type === "edge.chosen") {
      const limit = event.payload.atVisitLimit;
      if (limit?.answer === "again")
        round = { limited: limit.stage, entered: new Set() };
    } else if (round === undefined) {
      continue;
    } else if (event.type === "gate.opened") {
      // The task came back to the limited stage, and its gate opened there.
      if (event.payload.visitLimit?.to === round.limited) round = undefined;
    } else if (event.type === "stage.started" && event.stage !== undefined) {
      const back =
        event.stage === round.limited && round.entered.has(event.stage);
      if (back) round = undefined;
      else round.entered.add(event.stage);
    }
  }
  return round;
}

/**
 * Whether the task may enter `target`, a stage at its limit, once more because the last `again`
 * allowed one more round: the task has not come back to the stage that `again` was given for, and
 * has not entered `target` in this round yet. That `target` is in the loop needs no look at the
 * blueprint: a stage at its limit was entered before the `again`, and the task came from there to
 * the limited stage. One outside the loop is entered for the first time after it, and by the time
 * it is at its limit it has been entered in this round.
 */
export function inExtraRound(
  events: readonly OfsEvent[],
  target: string,
): boolean {
  const round = openRound(events);
  if (round === undefined || target === round.limited) return false;
  return !round.entered.has(target);
}
