/**
 * Answers a gate for the page: the body of `POST /api/act/answer` becomes the answer `ofs answer`
 * would record, and is written through the functions that command calls (`giveAnswer` for a
 * person, `answerGateAsDelegate` for a delegate), so the log holds one kind of answer. The event
 * says where it came from: channel `control-room`, no interactive terminal, and the actor the
 * request's identity gives.
 *
 * A runtime is opened for the one answer and closed after it, as a command does. Nothing here
 * continues the task: a runner takes it on, and without one it waits for `ofs start`.
 */
import type { Acts, AnswerBody, Answered } from "../../act.js";
import { criteriaOf, type CriterionEdit } from "../../../exec/criteria.js";
import { GateAnswerError } from "../../../exec/gates.js";
import {
  answerGateAsDelegate,
  DelegateError,
} from "../../../runtime/delegate.js";
import {
  giveAnswer,
  HumanOnlyError,
  type HumanAnswer,
} from "../../../runtime/human.js";
import { LookupError } from "../../../runtime/records.js";
import { openRuntime } from "../../../runtime/runtime.js";
import { ActRefused, shell } from "./refused.js";

/** `ofs answer` for this gate, choice and target; the text and the criteria are the person's to add. */
const answerCommand = (body: Pick<AnswerBody, "gate" | "choice" | "to">) =>
  shell([
    "ofs",
    "answer",
    body.gate,
    ...(body.choice === undefined ? [] : [body.choice]),
    ...(body.to === undefined ? [] : ["--to", body.to]),
  ]);

/** The single changes of a body, in the order `ofs answer` applies its flags. */
function editsOf(body: AnswerBody): CriterionEdit[] {
  return [
    ...(body.removeCriteria ?? []).map((id) => ({ op: "remove", id }) as const),
    ...(body.changeCriteria ?? []).map(
      ({ id, text }) => ({ op: "change", id, text }) as const,
    ),
    ...(body.addCriteria ?? []).map((text) => ({ op: "add", text }) as const),
  ];
}

/** The body as the answer the runtime takes; 422 for a list of criteria it would not read. */
function answerOf(body: AnswerBody, command: string): HumanAnswer {
  const answer: HumanAnswer = {};
  if (body.choice !== undefined) answer.choice = body.choice;
  if (body.text !== undefined && body.text.trim() !== "")
    answer.text = body.text;
  if (body.to !== undefined) answer.to = body.to;
  if (body.request !== undefined) answer.request = body.request;
  const edits = editsOf(body);
  if (body.criteria !== undefined) {
    const read = criteriaOf(body.criteria);
    if (read.criteria === undefined)
      throw new ActRefused(422, `criteria ${read.problem}`, command);
    answer.criteria = read.criteria;
  } else if (edits.length > 0) answer.criteriaEdits = edits;
  return answer;
}

const STATUS = {
  "unknown-gate": 404,
  "already-answered": 409,
  "task-closed": 409,
  "invalid-choice": 422,
  "empty-answer": 422,
  "criteria-refused": 422,
  "target-refused": 422,
  "proposal-refused": 422,
} satisfies Record<GateAnswerError["code"], number>;

/** The refusal the page is told, in the runtime's own sentence; anything else names no cause. */
function refusalOf(error: unknown, command: string): ActRefused {
  if (error instanceof ActRefused) return error;
  if (error instanceof GateAnswerError)
    return new ActRefused(STATUS[error.code], error.message, command);
  if (error instanceof LookupError)
    return new ActRefused(404, error.message, command);
  if (error instanceof DelegateError || error instanceof HumanOnlyError)
    return new ActRefused(403, error.message, command);
  return new ActRefused(
    500,
    "the answer could not be recorded; the command says why in a terminal",
    command,
  );
}

/**
 * Records the answer of `body` as `acts`, on the machine whose environment is `env`. The two
 * functions make their own checks again: a person's answer is refused where an agent's marker is
 * set, and a delegate's where the machine config does not allow it.
 */
export async function recordAnswer(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: AnswerBody,
): Promise<Answered> {
  const command = answerCommand(body);
  if (acts.kind === "none") throw new ActRefused(403, acts.reason, command);
  const runtime = openRuntime({ env, onNotice: () => {} });
  try {
    if (acts.kind !== "person" && body.request !== undefined)
      throw new ActRefused(
        403,
        "only a person approves a proposed improvement",
        command,
      );
    const answer = answerOf(body, command);
    const { gate, started } =
      acts.kind === "person"
        ? await giveAnswer(runtime, body.gate, answer, {
            channel: "control-room",
            interactive: false,
            name: acts.name,
          })
        : {
            gate: answerGateAsDelegate(runtime, body.gate, answer, {
              delegate: acts.name,
              channel: "control-room",
              via: "control-room",
              interactive: false,
            }),
            started: undefined,
          };
    const answered: Answered = {
      gate: { id: gate.id, taskId: gate.taskId },
      runnerAlive: runtime.machine.runtimeProcess()?.alive ?? false,
    };
    if (started !== undefined) answered.started = started;
    return answered;
  } catch (error) {
    throw refusalOf(error, command);
  } finally {
    await runtime.close();
  }
}
