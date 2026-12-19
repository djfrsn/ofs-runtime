import { newEvent, type EventContext } from "./events.js";
import type { GateRecord, Store } from "./store.js";

type GateAnswerErrorCode =
  | "unknown-gate"
  | "already-answered"
  | "invalid-choice"
  | "empty-answer"
  | "task-closed";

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
  try {
    return writeAnswer(store, gateId, input, answeredBy);
  } catch (error) {
    // A refused answer is still a human intervention: log it (outside the rolled-back transaction).
    if (error instanceof GateAnswerError && error.code !== "unknown-gate")
      logRejection(store, gateId, input, answeredBy, error);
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
  const payload: {
    gateId: string;
    gate: string;
    choice?: string;
    text?: string;
    by: string;
    channel: string;
    reason: string;
  } = {
    gateId,
    gate: gate.gate,
    by,
    channel: input.channel ?? "api",
    reason: error.code,
  };
  if (input.choice !== undefined) payload.choice = input.choice;
  if (input.text !== undefined) payload.text = input.text;
  store.append(
    gate.taskId,
    [newEvent("gate.answer_rejected", payload)],
    openedContext(store, gate),
  );
}

function writeAnswer(
  store: Store,
  gateId: string,
  input: GateAnswerInput,
  answeredBy: string,
): GateRecord {
  return store.transaction(() => {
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
    if (
      !task ||
      task.status === "cancelled" ||
      task.status === "failed" ||
      task.status === "completed"
    ) {
      throw new GateAnswerError(
        "task-closed",
        `the task of gate ${gateId} is no longer running`,
      );
    }
    const choice = input.choice?.trim() || undefined;
    // The human's exact words: only an all-blank text counts as no text.
    const text =
      input.text !== undefined && input.text.trim() !== ""
        ? input.text
        : undefined;
    if (gate.answers) {
      if (choice === undefined || !gate.answers.includes(choice)) {
        throw new GateAnswerError(
          "invalid-choice",
          `gate ${gateId} accepts only: ${gate.answers.join(", ")}${choice === undefined ? "" : ` (got ${JSON.stringify(choice)})`}`,
        );
      }
    } else if (choice === undefined && text === undefined) {
      throw new GateAnswerError(
        "empty-answer",
        `gate ${gateId} needs an answer`,
      );
    }
    const payload: {
      gateId: string;
      gate: string;
      choice?: string;
      text?: string;
      by: string;
      channel: string;
      interactive?: boolean;
    } = {
      gateId,
      gate: gate.gate,
      by: answeredBy,
      channel: input.channel ?? "api",
    };
    if (input.interactive !== undefined)
      payload.interactive = input.interactive;
    if (choice !== undefined) payload.choice = choice;
    if (text !== undefined) payload.text = text;
    store.append(
      gate.taskId,
      [newEvent("gate.answered", payload)],
      openedContext(store, gate),
    );
    return store.getGate(gateId) as GateRecord;
  });
}

/** The context (run, stage, worker) of the event that opened the gate. */
function openedContext(store: Store, gate: GateRecord): EventContext {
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
