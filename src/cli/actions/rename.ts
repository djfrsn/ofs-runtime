/** The work of `ofs rename`; `src/cli/commands/rename.ts` declares the command. */
import { commandActor } from "../../runtime/actor.js";
import { renameTask } from "../../runtime/rename.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export function renameAction(
  context: CliContext,
  taskId: string,
  name: string,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const { task, renamed } = renameTask(runtime, named, name, {
      actor: commandActor(runtime),
      interactive: context.options.interactive ?? process.stdin.isTTY === true,
    });
    const what =
      task.name === undefined
        ? renamed
          ? "has no name any more"
          : "has no name to take away: nothing was changed"
        : renamed
          ? "has its new name"
          : "already has this name: nothing was changed";
    context.io.stdout(
      `${taskName(task.id, task.ticket, task.name)} in ${task.factory.name} ${what}\n`,
    );
    return EXIT.ok;
  });
}
