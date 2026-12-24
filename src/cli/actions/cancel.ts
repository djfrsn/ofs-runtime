/** The work of `ofs cancel`; `src/cli/commands/cancel.ts` declares the command. */
import { getTask } from "../../runtime/api.js";
import { cancelTaskAsDelegate } from "../../runtime/delegate-commands.js";
import { cancelTask } from "../../runtime/human.js";
import type { CancelOptions } from "../../runtime/task-commands.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { asDelegateText, commandGiver } from "../human-terminal.js";
import { taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

const COMMAND = { name: "cancel", action: "cancel a task" } as const;

export interface CancelFlags {
  reason?: string;
  /** `--as <delegate>`: cancel as a delegate this machine declares, not as a person. */
  as?: string;
}

export function cancelAction(
  context: CliContext,
  taskId: string,
  opts: CancelFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const giver = commandGiver(context, runtime, COMMAND, opts.as);
    const cancellation: CancelOptions = {};
    if (opts.reason !== undefined) cancellation.reason = opts.reason;
    // The factory's `x-ofs.finally` steps run in this process when no runner
    // holds the task, so the command can take as long as they do (docs/cli.md).
    cancellation.onFinallyStep = (step) =>
      context.io.stdout(`  finally ${step.name}: ${step.command}\n`);
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const task = await (giver.delegate === undefined
      ? cancelTask(runtime, named, { ...giver, ...cancellation })
      : cancelTaskAsDelegate(runtime, named, { ...giver, ...cancellation }));
    context.io.stdout(
      `${taskName(task.id, task.ticket)} in ${task.factory.name} is ${task.status}${asDelegateText(opts.as)}\n`,
    );
    if (getTask(runtime, task.id).repositories.some((w) => w.present)) {
      context.io.stdout(
        `  its worktree is kept until you run: ofs clean ${task.id} (the branch stays after that too)\n`,
      );
    }
    return EXIT.ok;
  });
}
