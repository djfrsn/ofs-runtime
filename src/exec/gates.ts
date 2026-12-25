import { noteActor, type Actor } from "./actor.js";
import { CRITERIA_EVENTS } from "./answerer.js";
import {
  criteriaAfter,
  criteriaEdited,
  type CriteriaAfter,
  type CriterionEdit,
} from "./criteria.js";
import {
  newEvent,
  type DelegateRulePayload,
  type EventContext,
  type PayloadMap,
  type TaskCriterion,
} from "./events.js";
import {
  criteriaLimitRefusal,
  criteriaRefusalAt,
  proposalAnswer,
} from "./rework-criteria.js";
import { ITERATE, RUN_TO_GATE, targetRefusal } from "./run-to.js";
import { behindRefusal } from "./run-to-ahead.js";
import { proposalRefusal } from "./proposal-answer.js";
import { TERMINAL_STATUSES, type GateRecord, type Store } from "./store.js";

export type GateAnswerErrorCode =
  | "unknown-gate"
  | "already-answered"
  | "invalid-choice"
  | "empty-answer"
  | "task-closed"
  | "criteria-refused"
  | "target-refused"
  | "proposal-refused";

/** Mistakes in the command, like an invalid file: no answer was refused, so none is logged. */
const NOT_LOGGED: readonly GateAnswerErrorCode[] = [
  "unknown-gate",
  "criteria-refused",
  "target-refused",
  "proposal-refused",
];

export class GateAnswerError extends Error {
  readonly code: GateAnswerErrorCode;
  constructor(code: GateAnswerErrorCode, message: string) {
    super(message);
    this.code = code;
  }
}

export interface GateAnswerInput {
  /** Required when the gate declares `x-ofs.answers`; must be one of them. */
  choice?: string;
  /** Free text, kept verbatim. Required when the gate has no `x-ofs.answers` and no choice is given. */
  text?: string;
  /** Where the answer came from, e.g. `cli`, `mcp`. Default `api`. */
  channel?: string;
  /** Whether it was given in an interactive terminal; recorded when known. */
  interactive?: boolean;
  /** The delegate that answered, when `answeredBy` is `delegate` (`ofs answer --as`, docs/cli.md). */
  delegate?: string;
  /** The rule of the machine config that allowed that delegate's answer, as declared. */
  rule?: DelegateRulePayload;
  /** The task's criteria from this answer on; only with a choice that sends the task back to work or approves a proposal. */
  criteria?: TaskCriterion[];
  /** Single changes to the criteria in force, in place of `criteria`; under the same rule. */
  criteriaEdits?: CriterionEdit[];
  /** Called with what the answer does to the criteria, once it is known to be valid and before it is recorded. */
  onCriteria?: (after: CriteriaAfter) => void;
  /** Who answers, as the event records them beside `answeredBy`. */
  actor?: Actor | undefined;
  /** How far the task runs from this answer on: one of the `targets` the gate was opened with. */
  to?: string;
  /** The task an approved improvement started, written with the answer (`approve-proposal.ts`). */
  started?: Omit<PayloadMap["improvement.approved"], "gateId">;
}

/**
 * The only function that writes a gate answer. It validates the answer and appends a
 * `gate.answered` event if, and only if, the gate is still open (one transaction: a second answer
 * is rejected). The task continues on its next `run`.
 */
export function answerGate(
  store: Store,
  gateId: string,
  input: GateAnswerInput,
  answeredBy: string,
): GateRecord {
  return logged(store, gateId, input, answeredBy, () =>
    writeAnswer(store, gateId, input, answeredBy),
  );
}

/** Runs `act`. A refused answer is still a human intervention: it is logged, outside of `act`. */
function logged<T>(
  store: Store,
  gateId: string,
  input: GateAnswerInput,
  by: string,
  act: () => T,
): T {
  try {
    return act();
  } catch (error) {
    if (error instanceof GateAnswerError && !NOT_LOGGED.includes(error.code))
      logRejection(store, gateId, input, by, error);
    throw error;
  }
}

function logRejection(
  store: Store,
  gateId: string,
  input: GateAnswerInput,
  by: string,
  error: GateAnswerError,
): void {
  const gate = store.getGate(gateId);
  if (!gate) return;
  const payload: PayloadMap["gate.answer_rejected"] = {
    gateId,
    gate: gate.gate,
    by,
    channel: input.channel ?? "api",
    reason: error.code,
  };
  if (input.choice !== undefined) payload.choice = input.choice;
  if (input.text !== undefined) payload.text = input.text;
  if (input.delegate !== undefined) payload.delegate = input.delegate;
  noteActor(payload, input.actor);
  store.append(
    gate.taskId,
    [newEvent("gate.answer_rejected", payload)],
    openedContext(store, gate),
  );
}

/** An answer that may be written: the open gate, and the choice and text as they will be kept. */
interface ValidAnswer {
  gate: GateRecord;
  choice: string | undefined;
  text: string | undefined;
  /** The list a worker proposed, when this answer approves it (`proposal.ts`). */
  approved?: TaskCriterion[];
}

/**
 * Whether the answer may touch the criteria; throws the GateAnswerError that refuses it. An
 * answer that approves a proposal returns the proposed list; any other may carry criteria only
 * when it sends the task back to work.
 */
function criteriaRule(
  store: Store,
  gate: GateRecord,
  input: GateAnswerInput,
  choice: string | undefined,
): TaskCriterion[] | undefined {
  const carries =
    input.criteria !== undefined || input.criteriaEdits !== undefined;
  const proposal = proposalAnswer(store, gate, choice, carries);
  const refusal = carries
    ? criteriaRefusalAt(store, gate, choice)
    : proposal?.refused;
  if (refusal !== undefined)
    throw new GateAnswerError("criteria-refused", refusal);
  return proposal?.approves?.criteria;
}

/** The gate, if it is open and its task still runs; otherwise the GateAnswerError that refuses any answer. */
function openGate(store: Store, gateId: string): GateRecord {
  const gate = store.getGate(gateId);
  if (!gate)
    throw new GateAnswerError(
      "unknown-gate",
      `no gate ${gateId} in this factory`,
    );
  if (gate.status !== "open")
    throw new GateAnswerError(
      "already-answered",
      `gate ${gateId} was already answered`,
    );
  const task = store.getTask(gate.taskId);
  if (!task || TERMINAL_STATUSES.includes(task.status)) {
    throw new GateAnswerError(
      "task-closed",
      `the task of gate ${gateId} is no longer running`,
    );
  }
  return gate;
}

/** Throws what is wrong with an answer at the gate of a proposed improvement (docs/improve.md). */
function refuseUnfitProposal(...asked: Parameters<typeof proposalRefusal>) {
  const refused = proposalRefusal(...asked);
  if (refused !== undefined) throw new GateAnswerError(...refused);
}

/** Checks an answer against the gate and its task; throws the GateAnswerError that refuses it. */
function validAnswer(
  store: Store,
  gateId: string,
  input: GateAnswerInput,
): ValidAnswer {
  const gate = openGate(store, gateId);
  const choice = input.choice?.trim() || undefined;
  // The human's exact words: only an all-blank text counts as no text.
  const text =
    input.text !== undefined && input.text.trim() !== ""
      ? input.text
      : undefined;
  const approved = criteriaRule(store, gate, input, choice);
  if (gate.answers) {
    if (choice === undefined || !gate.answers.includes(choice)) {
      throw new GateAnswerError(
        "invalid-choice",
        `gate ${gateId} accepts only: ${gate.answers.join(", ")}${choice === undefined ? "" : ` (got ${JSON.stringify(choice)})`}`,
      );
    }
  } else if (choice === undefined && text === undefined) {
    throw new GateAnswerError("empty-answer", `gate ${gateId} needs an answer`);
  }
  refuseUnfitProposal(store, gate, {
    choice,
    text,
    started: input.started !== undefined,
  });
  if (gate.gate === RUN_TO_GATE && choice === ITERATE && text === undefined)
    throw new GateAnswerError(
      "empty-answer",
      `${ITERATE} needs a note that says what to change: --text "<your note>"`,
    );
  return approved === undefined
    ? { gate, choice, text }
    : { gate, choice, text, approved };
}

/** The parts of an answer that change the task's criteria, as every way to answer passes them on. */
export type AnswerCriteria = Pick<
  GateAnswerInput,
  "criteria" | "criteriaEdits" | "onCriteria"
>;

/** Copies the criteria parts a caller gave onto the answer that is written. */
export function carryCriteria(to: GateAnswerInput, from: AnswerCriteria): void {
  if (from.criteria !== undefined) to.criteria = from.criteria;
  if (from.criteriaEdits !== undefined) to.criteriaEdits = from.criteriaEdits;
  if (from.onCriteria !== undefined) to.onCriteria = from.onCriteria;
}

/**
 * What a valid answer does to the task's criteria; undefined when it does not touch them. An
 * answer that approves a proposal and changes nothing of it puts the `approved` list in force.
 */
function criteriaOfAnswer(
  store: Store,
  gate: GateRecord,
  input: GateAnswerInput,
  approved?: TaskCriterion[],
): CriteriaAfter | undefined {
  const { criteria, criteriaEdits: edits } = input;
  if (criteria === undefined && edits === undefined)
    return approved && { before: approved, criteria: approved, ops: [] };
  const events = store.eventsOf(gate.taskId, CRITERIA_EVENTS);
  const both = { problem: "a whole list and single changes were both given" };
  const edited =
    edits === undefined
      ? criteriaAfter(events, criteria ?? [])
      : criteria === undefined
        ? criteriaEdited(events, edits)
        : both;
  const problem =
    "problem" in edited
      ? edited.problem
      : criteriaLimitRefusal(store, gate.taskId, edited.criteria.length);
  if ("problem" in edited || problem !== undefined)
    throw new GateAnswerError(
      "criteria-refused",
      `the criteria cannot be changed so at gate ${gate.id} (${gate.gate}): ${problem}`,
    );
  return edited;
}

/**
 * Refuses an answer that could not be written now, and logs the refusal: for an answer that starts
 * a task before it is written.
 */
export function checkAnswer(
  store: Store,
  gateId: string,
  input: GateAnswerInput,
  answeredBy: string,
): void {
  logged(store, gateId, input, answeredBy, () =>
    validAnswer(store, gateId, input),
  );
}

function writeAnswer(
  store: Store,
  gateId: string,
  input: GateAnswerInput,
  answeredBy: string,
): GateRecord {
  return store.transaction(() => {
    const { gate, choice, text, approved } = validAnswer(store, gateId, input);
    const payload: PayloadMap["gate.answered"] = {
      gateId,
      gate: gate.gate,
      by: answeredBy,
      channel: input.channel ?? "api",
    };
    if (input.interactive !== undefined)
      payload.interactive = input.interactive;
    if (choice !== undefined) payload.choice = choice;
    if (text !== undefined) payload.text = text;
    if (input.delegate !== undefined) payload.delegate = input.delegate;
    if (input.rule !== undefined) payload.rule = input.rule;
    const { to } = input;
    if (to !== undefined) {
      const refusal =
        targetRefusal(store, gate, { to, choice, by: answeredBy }) ??
        behindRefusal(store, gate, { to, choice });
      if (refusal !== undefined)
        throw new GateAnswerError("target-refused", refusal);
      payload.to = to;
    }
    const after = criteriaOfAnswer(store, gate, input, approved);
    if (after !== undefined) {
      payload.criteria = after.criteria;
      payload.criteriaOps = after.ops;
      input.onCriteria?.(after);
    }
    noteActor(payload, input.actor);
    const events = [newEvent("gate.answered", payload)];
    if (input.started !== undefined)
      events.push(
        newEvent("improvement.approved", { gateId, ...input.started }),
      );
    store.append(gate.taskId, events, openedContext(store, gate));
    const answered = store.getGate(gateId);
    if (!answered)
      throw new GateAnswerError(
        "unknown-gate",
        `no gate ${gateId} in this factory`,
      );
    return answered;
  });
}

/** The context (run, stage, worker) of the event that opened the gate. */
export function openedContext(store: Store, gate: GateRecord): EventContext {
  const opened = store
    .events(gate.taskId)
    .find((e) => e.type === "gate.opened" && e.payload.gateId === gate.id);
  const context: EventContext = {
    runId: opened?.runId ?? `${gate.taskId}/root`,
    stage: gate.stage,
  };
  if (opened?.worker !== undefined) context.worker = opened.worker;
  return context;
}
