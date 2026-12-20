/** The work of `ofs retry`; `src/cli/commands/retry.ts` declares the command. */
import { retryTask } from "../../runtime/human.js";
import type { CliContext } from "../context.js";
import { continueAfter } from "./answer.js";
import { humanTerminal } from "../human-terminal.js";
import { withRuntime } from "../shared.js";

/** Who retries and the note for the log, as `retryTask` takes it. */
type Retry = NonNullable<Parameters<typeof retryTask>[2]>;

export interface RetryFlags {
  note?: string;
  run: boolean;
  json?: boolean;
}

export function retryAction(
  context: CliContext,
  taskId: string,
  opts: RetryFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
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
  });
}
