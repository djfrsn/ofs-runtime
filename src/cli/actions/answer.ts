/** The work of `ofs answer`; `src/cli/commands/answer.ts` declares the command. */
import { answererText } from "../../exec/answerer.js";
import { runtimeProcessAlive } from "../../runtime/api.js";
import { answerGateAsDelegate } from "../../runtime/delegate.js";
import { answerGate } from "../../runtime/human.js";
import type { GateSummary } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { continueHere } from "../continue.js";
import { humanTerminal } from "../human-terminal.js";
import { json, withRuntime } from "../shared.js";

/** The choice and the text of an answer, as `answerGate` takes them. */
type GateAnswer = Parameters<typeof answerGate>[2];

/**
 * After a human action (answer, retry): continue the task here unless `--no-run`, or unless a
 * runtime process is alive (it picks the task up). Returns the exit code.
 */
export async function continueAfter(
  runtime: Runtime,
  io: CliIO,
  taskId: string,
  run: boolean,
  asJson: boolean,
): Promise<number> {
  if (!run) {
    if (!asJson)
      io.stdout(
        `task ${taskId} continues on its next run (ofs resume ${taskId}, or a runtime process)\n`,
      );
    return EXIT.ok;
  }
  if (runtimeProcessAlive(runtime)) {
    if (!asJson) io.stdout(`the runtime process picks task ${taskId} up\n`);
    return EXIT.ok;
  }
  return continueHere(runtime, io, taskId, asJson);
}

/** Options of `ofs answer` that decide who the answer is recorded as. */
export interface AnswerOptions {
  text?: string;
  run: boolean;
  json?: boolean;
  /** `--as <delegate>`: answer as a delegate this machine declares, not as a person. */
  as?: string;
}

/**
 * Records the answer: as a person through the human channel, or as the delegate `--as` names,
 * which does not go through that channel at all (`src/runtime/delegate.ts`, docs/cli.md).
 */
function recordAnswer(
  context: CliContext,
  runtime: Runtime,
  gateId: string,
  answer: GateAnswer,
  opts: AnswerOptions,
): GateSummary {
  const interactive =
    context.options.interactive ?? process.stdin.isTTY === true;
  if (opts.as === undefined) {
    const terminal = humanTerminal(context, runtime, "answer a gate");
    return answerGate(runtime, gateId, answer, terminal);
  }
  return answerGateAsDelegate(runtime, gateId, answer, {
    delegate: opts.as,
    interactive,
  });
}

export function answerAction(
  context: CliContext,
  gateId: string,
  choice: string | undefined,
  opts: AnswerOptions,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const answer: GateAnswer = {};
    if (choice !== undefined) answer.choice = choice;
    if (opts.text !== undefined) answer.text = opts.text;
    const gate = recordAnswer(context, runtime, gateId, answer, opts);
    if (opts.json && !opts.run) {
      json(io, { gate });
      return EXIT.ok;
    }
    if (!opts.json)
      io.stdout(
        `answered gate ${gate.gate} (${gate.id}) of task ${gate.taskId} in ${gate.factory.name}${gate.delegate === undefined ? "" : ` as ${answererText(gate.answeredBy ?? "", gate.delegate)}`}\n`,
      );
    return continueAfter(
      runtime,
      io,
      gate.taskId,
      opts.run,
      opts.json === true,
    );
  });
}
