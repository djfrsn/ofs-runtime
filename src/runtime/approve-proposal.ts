/**
 * Approving a proposed improvement (docs/improve.md, "The answer"): the one new task that makes the
 * change is created in the transaction that writes the answer, so a process that dies has done both
 * or neither, and of two approvals the second finds the gate answered and creates nothing.
 *
 * Not guarded here: `human.ts` wraps it with the human-only guard, and is the only importer.
 */
import { criteriaOf } from "../exec/criteria.js";
import { newEvent, type PayloadMap } from "../exec/events.js";
import {
  answerGate,
  checkAnswer,
  GateAnswerError,
  type GateAnswerInput,
} from "../exec/gates.js";
import { rootRunId } from "../exec/ids.js";
import { markedLines } from "../exec/log-evidence.js";
import { proposalAt } from "../exec/proposal-answer.js";
import { startTask } from "./api.js";
import type { locateGate } from "./records.js";
import type { Runtime } from "./runtime.js";

/** One outcome, for a factory that takes no request without criteria. */
const CRITERION =
  "Given the situation the request describes, when it comes up again, then what the request says must be different is so.";

type Located = ReturnType<typeof locateGate>;

/** Whether the answer approves a proposal whose approval starts a task. */
function startsTask({ store, gate }: Located, input: GateAnswerInput): boolean {
  const proposal = proposalAt(store, gate);
  return (
    proposal !== undefined &&
    proposal.kind !== "machine" &&
    input.choice?.trim() === "approve"
  );
}

/**
 * Writes the answer and starts the task, and returns the task's id; undefined when the answer is
 * none that starts a task, and then nothing is written. `edited` is the request as the person
 * changed it.
 */
export async function approveProposal(
  runtime: Runtime,
  located: Located,
  input: GateAnswerInput,
  how: { by: string; edited?: string | undefined },
): Promise<string | undefined> {
  const { entry, store, gate } = located;
  const { by, edited } = how;
  if (!startsTask(located, input)) {
    if (edited === undefined) return undefined;
    throw new GateAnswerError(
      "proposal-refused",
      `gate ${gate.id} takes no request: a request goes with the approval of a proposal that starts a task`,
    );
  }
  const proposal = proposalAt(store, gate);
  const proposed = proposal?.request ?? "";
  const request = edited === undefined ? proposed : edited.trim();
  if (request === "")
    throw new GateAnswerError(
      "proposal-refused",
      "the request is empty: the task that makes the change needs one",
    );
  const answerWith = (task: string): GateAnswerInput => ({
    ...input,
    started: { task, request, changed: request !== proposed },
  });
  // Refused and logged before anything is built for the task.
  checkAnswer(store, gate.id, answerWith(""), by);
  const from: PayloadMap["task.from_proposal"] = { proposal: gate.taskId };
  const log = markedLines(
    store.eventsOf(gate.taskId, ["task.created", "improvement.asked"]),
  );
  if (log !== "") from.log = log;
  const start: Parameters<typeof startTask>[1] = {
    request,
    criteria: criteriaOf([CRITERION]).criteria ?? [],
    detach: true,
    factory: entry.id,
    onCreated: (task) => {
      answerGate(store, gate.id, answerWith(task), by);
      store.append(task, [newEvent("task.from_proposal", from)], {
        runId: rootRunId(task),
      });
    },
  };
  if (proposal?.title) start.name = proposal.title;
  if (input.actor !== undefined) start.actor = input.actor;
  try {
    return (await startTask(runtime, start)).task.id;
  } catch (error) {
    // Answered by somebody else meanwhile: the refusal rolled back with the task, so it is logged now.
    if (error instanceof GateAnswerError)
      checkAnswer(store, gate.id, answerWith(""), by);
    throw error;
  }
}
