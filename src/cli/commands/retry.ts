import { retryTask } from "../../runtime/human.js";
import type { CliCommand } from "../context.js";
import { continueAfter } from "./answer.js";
import { humanTerminal, withRuntime } from "../shared.js";

/** Who retries and the note for the log, as `retryTask` takes it. */
type Retry = NonNullable<Parameters<typeof retryTask>[2]>;

/** `ofs retry <task> [--note "..."] [--no-run] [--json]` */
export const retryCommand: CliCommand = {
  register(program, context) {
    program
      .command("retry")
      .description(
        "Retry a failed task from the step that failed, then continue it here (unless a runtime process runs it)",
      )
      .argument("<task>", "task id, or a ticket key only one task carries")
      .option("--note <text>", "a note for the log")
      .option("--no-run", "only mark the task for retry")
      .option("--json", "print the result as JSON")
      .action(
        (
          taskId: string,
          opts: { note?: string; run: boolean; json?: boolean },
        ) =>
          withRuntime(context, async (runtime) => {
            const terminal = humanTerminal(context, runtime, "retry a task");
            const retry: Retry = { ...terminal };
            if (opts.note !== undefined) retry.note = opts.note;
            const task = retryTask(runtime, taskId, retry);
            if (!opts.json)
              context.io.stdout(
                `task ${task.id} in ${task.factory.name} will be retried\n`,
              );
            return continueAfter(
              runtime,
              context.io,
              task.id,
              opts.run,
              opts.json === true,
            );
          }),
      );
  },
};
