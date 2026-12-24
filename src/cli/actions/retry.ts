/** The work of `ofs retry`; `src/cli/commands/retry.ts` declares the command. */
import { delegateActor } from "../../runtime/actor.js";
import { retryTaskAsDelegate } from "../../runtime/delegate-commands.js";
import { retryTask } from "../../runtime/human.js";
import type { CliContext } from "../context.js";
import { continueAfter } from "./answer.js";
import { asDelegateText, commandGiver } from "../human-terminal.js";
import { taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

const COMMAND = { name: "retry", action: "retry a task" } as const;

export interface RetryFlags {
  note?: string;
  run: boolean;
  json?: boolean;
  /** `--as <delegate>`: retry as a delegate this machine declares, not as a person. */
  as?: string;
}

export function retryAction(
  context: CliContext,
  taskId: string,
  opts: RetryFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const giver = commandGiver(context, runtime, COMMAND, opts.as);
    const note = opts.note === undefined ? {} : { note: opts.note };
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const task =
      giver.delegate === undefined
        ? retryTask(runtime, named, { ...giver, ...note })
        : retryTaskAsDelegate(runtime, named, { ...giver, ...note });
    if (!opts.json)
      context.io.stdout(
        `${taskName(task.id, task.ticket)} in ${task.factory.name} will be retried${asDelegateText(opts.as)}\n`,
      );
    return continueAfter(runtime, context.io, task, {
      run: opts.run,
      json: opts.json === true,
      actor: opts.as === undefined ? undefined : delegateActor(opts.as),
    });
  });
}
