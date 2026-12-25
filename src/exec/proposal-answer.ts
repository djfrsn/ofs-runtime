/**
 * What an answer to a proposed improvement must hold (docs/improve.md, "The answer"): a note to
 * send it back, a reason to reject it, and for an approval the task that makes the change. Read
 * from the log, so it holds on every way an answer is given.
 */
import type { EventOf } from "./events.js";
import type { GateAnswerErrorCode } from "./gates.js";
import type { GateRecord, Store } from "./store.js";

/** The proposal that waits at the gate; undefined for every other gate. */
export function proposalAt(
  store: Store,
  gate: GateRecord,
): EventOf<"improvement.proposed">["payload"] | undefined {
  const last = store.eventsOf(gate.taskId, ["improvement.proposed"]).at(-1);
  return last?.type === "improvement.proposed" &&
    last.payload.gate === gate.gate &&
    last.stage === gate.stage
    ? last.payload
    : undefined;
}

/** Why the answer is refused, as an error's code and message; undefined when it is not. */
export function proposalRefusal(
  store: Store,
  gate: GateRecord,
  answer: {
    choice: string | undefined;
    text: string | undefined;
    started: boolean;
  },
): [GateAnswerErrorCode, string] | undefined {
  const proposal = proposalAt(store, gate);
  if (proposal === undefined) return undefined;
  const { choice, text } = answer;
  if (choice !== "approve")
    return text === undefined
      ? [
          "empty-answer",
          choice === "reject"
            ? `reject needs a reason, which the next proposal on these problems is given: --text "<your reason>"`
            : `send-back needs a note that says what to change: --text "<your note>"`,
        ]
      : undefined;
  const starts = proposal.kind !== "machine";
  if (starts === answer.started) return undefined;
  return [
    "proposal-refused",
    starts
      ? `approving gate ${gate.id} starts a task, which this way of answering cannot do: use ofs answer or the proposal's page`
      : `proposal ${gate.taskId} asks for something on this machine: approving it starts no task, so there is no request to change`,
  ];
}
