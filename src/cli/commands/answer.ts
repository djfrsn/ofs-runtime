import type { AnswerOptions } from "../actions/answer.js";
import type { CliCommand } from "../context.js";

/** Collects a flag that may be given more than once. */
const each = (value: string, all: string[] = []): string[] => [...all, value];

/** `ofs answer <gate-id> [choice] [--text "..."] [--criteria <file>] [--add-criterion <text>] [--remove-criterion <id>] [--change-criterion <id>=<text>] [--to <target>] [--request <file>] [--as <delegate>] [--no-run] [--json]` */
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
        "your answer in words: the whole answer at a gate without choices, or beside the choice",
      )
      .option(
        "--criteria <file>",
        "with a choice that sends the task back to work: a text file with the acceptance criteria that replace the task’s, in the form ofs run --criteria takes. Best written as outcomes someone can observe, not as instructions",
      )
      .option(
        "--add-criterion <text>",
        "with such a choice: add one acceptance criterion to the task’s, which keeps the others (repeatable)",
        each,
      )
      .option(
        "--remove-criterion <id>",
        "with such a choice: remove the criterion with this id, as ofs show lists it (repeatable)",
        each,
      )
      .option(
        "--change-criterion <id=text>",
        "with such a choice: give the criterion with this id a new text; it keeps its id (repeatable)",
        each,
      )
      .option(
        "--to <target>",
        "how far the task runs from this answer on: next (the next stage), a checkpoint of the factory, or pull-request; pre-approvable gates on the way are answered by it",
      )
      .option(
        "--request <file>",
        "with approve, at the gate of a proposed improvement: a text file with the request its task gets, in place of the proposed one",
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
