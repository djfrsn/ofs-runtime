import { runtimeProcessAlive } from "../../runtime/api.js";
import { answerGate } from "../../runtime/human.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliCommand, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { continueHere, humanTerminal, json, withRuntime } from "../shared.js";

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

/** `ofs answer <gate-id> [choice] [--text "..."] [--no-run] [--json]` */
export const answerCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("answer")
      .description(
        "Answer an open gate, then continue its task here (unless a runtime process runs it)",
      )
      .argument("<gate-id>", "the gate id, as ofs inbox shows it")
      .argument("[choice]", "one of the gate’s allowed answers")
      .option(
        "--text <text>",
        "free text answer (or a note next to the choice)",
      )
      .option("--no-run", "only record the answer")
      .option("--json", "print the result as JSON")
      .action(
        (
          gateId: string,
          choice: string | undefined,
          opts: { text?: string; run: boolean; json?: boolean },
        ) =>
          withRuntime(context, async (runtime) => {
            const terminal = humanTerminal(context, runtime, "answer a gate");
            const answer: GateAnswer = {};
            if (choice !== undefined) answer.choice = choice;
            if (opts.text !== undefined) answer.text = opts.text;
            const gate = answerGate(runtime, gateId, answer, terminal);
            if (opts.json && !opts.run) {
              json(io, { gate });
              return EXIT.ok;
            }
            if (!opts.json)
              io.stdout(
                `answered gate ${gate.gate} (${gate.id}) of task ${gate.taskId} in ${gate.factory.name}\n`,
              );
            return continueAfter(
              runtime,
              io,
              gate.taskId,
              opts.run,
              opts.json === true,
            );
          }),
      );
  },
};
