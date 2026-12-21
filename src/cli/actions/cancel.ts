/** The work of `ofs cancel`; `src/cli/commands/cancel.ts` declares the command. */
import { getTask } from "../../runtime/api.js";
import { cancelTask } from "../../runtime/human.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

/** Who cancels and why, as `cancelTask` takes it. */
type Cancellation = NonNullable<Parameters<typeof cancelTask>[2]>;

export interface CancelFlags {
  reason?: string;
}

export function cancelAction(
  context: CliContext,
  taskId: string,
  opts: CancelFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const terminal = humanTerminal(context, runtime, "cancel a task");
    const cancellation: Cancellation = { ...terminal };
    if (opts.reason !== undefined) cancellation.reason = opts.reason;
    // The factory's `x-ofs.finally` steps run in this process when no runtime process
    // holds the task, so the command can take as long as they do (docs/cli.md).
    cancellation.onFinallyStep = (step) =>
      context.io.stdout(`  finally ${step.name}: ${step.command}\n`);
    // A task id, or a ticket key of the factory the current directory chooses (D-key-2).
    const named = await taskIdOf(runtime, taskId, runtime);
    const task = await cancelTask(runtime, named, cancellation);
    context.io.stdout(
      `${taskName(task.id, task.ticket)} in ${task.factory.name} is ${task.status}\n`,
    );
    if (getTask(runtime, task.id).repositories.some((w) => w.present)) {
      context.io.stdout(
        `  its worktree is kept until you run: ofs clean ${task.id} (the branch stays after that too)\n`,
      );
    }
    return EXIT.ok;
  });
}
