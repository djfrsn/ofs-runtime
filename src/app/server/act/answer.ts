/**
 * Answers a gate for the page: the body of `POST /api/act/answer` becomes the answer `ofs answer`
 * would record, and is written through the functions that command calls (`answerGate` for a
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
import { answerGate, HumanOnlyError } from "../../../runtime/human.js";
import { LookupError } from "../../../runtime/records.js";
import { openRuntime } from "../../../runtime/runtime.js";
import { HttpError } from "../../../ui/server/http.js";

type GateAnswer = Parameters<typeof answerGate>[2];

/** An act that was refused, with the command that does the same from a terminal. */
export class ActRefused extends HttpError {
  readonly command: string;
  constructor(status: number, message: string, command: string) {
    super(status, message);
    this.command = command;
  }
}

/** `ofs answer` for this gate and choice; the text and the criteria are the person's to add. */
const answerCommand = (body: Pick<AnswerBody, "gate" | "choice">) =>
  [
    "ofs",
    "answer",
    body.gate,
    ...(body.choice === undefined ? [] : [body.choice]),
  ]
    .map((word) =>
      /^[A-Za-z0-9_./:@=+-]+$/.test(word)
        ? word
        : `'${word.replaceAll("'", "'\\''")}'`,
    )
    .join(" ");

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
function answerOf(body: AnswerBody, command: string): GateAnswer {
  const answer: GateAnswer = {};
  if (body.choice !== undefined) answer.choice = body.choice;
  if (body.text !== undefined && body.text.trim() !== "")
    answer.text = body.text;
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
    const answer = answerOf(body, command);
    const gate =
      acts.kind === "person"
        ? answerGate(runtime, body.gate, answer, {
            channel: "control-room",
            interactive: false,
            name: acts.name,
          })
        : answerGateAsDelegate(runtime, body.gate, answer, {
            delegate: acts.name,
            channel: "control-room",
            via: "control-room",
            interactive: false,
          });
    return {
      gate: { id: gate.id, taskId: gate.taskId },
      runnerAlive: runtime.machine.runtimeProcess()?.alive ?? false,
    };
  } catch (error) {
    throw refusalOf(error, command);
  } finally {
    await runtime.close();
  }
}
