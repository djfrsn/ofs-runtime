import type { AnswerOptions } from "../actions/answer.js";
import type { CliCommand } from "../context.js";

/** `ofs answer <gate-id> [choice] [--text "..."] [--criteria <file>] [--as <delegate>] [--no-run] [--json]` */
export const answerCommand: CliCommand = {
  register(program, context) {
    program
      .command("answer")
      .description(
        "Answer an open gate, then continue its task here (unless a runner runs it)",
      )
      .argument("<gate-id>", "the gate id, as ofs gates shows it")
      .argument("[choice]", "one of the gate’s allowed answers")
      .option(
        "--text <text>",
        "free text answer (or a note next to the choice)",
      )
      .option(
        "--criteria <file>",
        "with a choice that sends the task back to work: a text file with the acceptance criteria that replace the task’s, in the form ofs run --criteria takes",
      )
      .option(
        "--as <delegate>",
        "answer as a delegate this machine declares (docs/cli.md), not as a person",
      )
      .option("--no-run", "only record the answer")
      .option("--json", "print the result as JSON")
      .action(
        async (
          gateId: string,
          choice: string | undefined,
          opts: AnswerOptions,
        ) => {
          const { answerAction } = await import("../actions/answer.js");
          await answerAction(context, gateId, choice, opts);
        },
      );
  },
};
