import type { QaFlags } from "../actions/qa.js";
import type { CliCommand } from "../context.js";

/**
 * `ofs qa <task> [accepted|returned|not-checked] [--found "<what>" ...] [--from F] [--fix] [--json]`,
 * `ofs qa check <task> [--commit <sha>] [--as <delegate>] [--json]`.
 */
export const qaCommand: CliCommand = {
  register(program, context) {
    const qa = program
      .command("qa")
      .description(
        "Record what was found in a task's change after it was merged, or list what was recorded (the task does not change)",
      )
      .argument(
        "<task>",
        "task id, a ticket key only one task carries, or the merged commit or pull request (number or address) the task landed",
      )
      .argument(
        "[result]",
        "accepted, returned (it found a problem) or not-checked (it could not be checked); without it the checks are listed",
      )
      .option("--found <what>", "what is wrong, for a returned check")
      .option("--severity <severity>", "how bad it is: high, medium or low")
      .option(
        "--category <category>",
        "what kind of problem it is, from the list of the review's findings (docs/review.md)",
      )
      .option(
        "--shown <how>",
        "how it was seen: a command, a test, a picture's name",
      )
      .option(
        "--review <said>",
        "what the task's reviewer had said of it: blocked, noted or silent (default: not compared)",
      )
      .option(
        "--cause <cause>",
        "how it is known that this task caused it: first-red, reproduced or said (default: said)",
      )
      .option(
        "--before <sha>",
        "with --cause first-red or reproduced: the commit before the task's, where it is still right",
      )
      .option(
        "--commit <sha>",
        "the commit that was looked at (default: the one the task landed)",
      )
      .option("--note <text>", "anything else about the check")
      .option(
        "--run <text>",
        "a word that groups the records one QA run made on several tasks",
      )
      .option(
        "--replaces <cycle>",
        "correct the check with this number: readers show this one, the log keeps both",
      )
      .option(
        "--from <file>",
        "read the check from a JSON file with the event's own fields, for several findings (docs/cli.md)",
      )
      .option(
        "--fix",
        "queue one new task for what was found, linked to this one, which does not run again",
      )
      .option(
        "--as <delegate>",
        "record it as a delegate this machine declares (docs/cli.md)",
      )
      .option("--json", "print the record, or the list, as JSON")
      .action(
        async (taskId: string, result: string | undefined, opts: QaFlags) => {
          const { qaAction } = await import("../actions/qa.js");
          await qaAction(context, taskId, result, opts);
        },
      );

    qa.command("check")
      .description(
        "Queue one task in which an agent, another one than the reviewer where the machine has one to choose, tries to break the change after the merge; what it finds is recorded for the finished task, which does not change",
      )
      .argument(
        "<task>",
        "task id, a ticket key only one task carries, or the merged commit or pull request (number or address) the task landed",
      )
      .option(
        "--commit <sha>",
        "the commit to check (default: the one the task landed)",
      )
      .option(
        "--as <delegate>",
        "start it as a delegate this machine declares (docs/cli.md)",
      )
      .option("--json", "print the task and both commits as JSON")
      .action(async (taskId: string, opts: QaFlags) => {
        const { qaCheckAction } = await import("../actions/qa.js");
        await qaCheckAction(context, taskId, opts);
      });
  },
};
