import type { RunOptions } from "../actions/run.js";
import type { CliCommand } from "../context.js";

/** `ofs run "<request>" [--factory F] [--stage S] [--risk T] [--effort L] [--criteria F] [--name N] [--ticket K] [--onto T] [--branch B] [--lands-in B] [--caused-by T] [--attach F] [--detach] [--json]` */
export const runCommand: CliCommand = {
  register(program, context) {
    program
      .command("run")
      .description(
        "Create a task and run it here until it completes, fails or waits at a gate",
      )
      .argument("<request>", "what the task should do")
      .option(
        "--factory <factory>",
        "factory name, id or path (default: chosen from the current directory)",
      )
      .option(
        "--stage <stage>",
        "start at this stage instead of the blueprint start",
      )
      .option(
        "--risk <tier>",
        "declare a risk tier for review stages: low, medium or high (it can raise the computed tier, never lower it)",
      )
      .option(
        "--effort <level>",
        "reasoning level for this task only, in place of the configured one: `<level>` for the role `implementer`, or `<role>=<level>` for another role; repeatable (docs/cli.md)",
        (value: string, all: string[] = []) => [...all, value],
      )
      .option(
        "--criteria <file>",
        "a text file with the acceptance criteria of the request: a list, numbered or with `-`, or paragraphs separated by a blank line (docs/cli.md). Best written as outcomes someone can observe (given/when/then), not as instructions, which go in the request. They are recorded with the task as AC1, AC2, ..., given to the implementing stages and validated by a review",
      )
      .option(
        "--name <text>",
        "a friendly label for the task, one line of at most 100 characters; it is shown wherever the task is (without one, the runtime takes one from the request: docs/cli.md)",
      )
      .option(
        "--ticket <key>",
        "the key of the ticket or slice of the plan this task belongs to; it is shown wherever the task is, names the task wherever a task id does, and is in the name of the task's branch (docs/cli.md, docs/delivery.md)",
      )
      .option(
        "--onto <task>",
        "start this task on top of another task of the same factory (its task id, or a ticket key only one task of that factory carries): its workspace is prepared from that task's branch and its pull request is opened against it (docs/delivery.md)",
      )
      .option(
        "--branch <name>",
        "the branch of the repository this task starts from and lands on: its work begins from that branch's newest commit on the remote and its pull request is opened against it (default: the branch the factory declares, else the default branch). auto: a small model reads the request and takes the branch that fits, or makes a new one (docs/delivery.md)",
      )
      .option(
        "--lands-in <name>",
        "the branch this task lands on, when that is another than the one it starts from: its pull request is opened against it (docs/delivery.md)",
      )
      .option(
        "--caused-by <task>",
        "the finished task of the same factory whose landed change caused what this one is to mend: its task id, its ticket key, or the merged commit or pull request (number or address) it landed; that task gets a returned check that names this one (docs/cli.md, ofs qa)",
      )
      .option(
        "--attach <file>",
        "attach a document to the task (.html, .htm, .md or .txt; repeatable)",
        (file: string, all: string[] = []) => [...all, file],
      )
      .option("--detach", "only queue the task; a runner (ofs start) runs it")
      .option("--json", "print only the result, as JSON")
      .action(async (request: string, opts: RunOptions) => {
        const { runAction } = await import("../actions/run.js");
        await runAction(context, request, opts);
      });
  },
};
