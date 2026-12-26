/** The work of `ofs pause` and `ofs stop <task>`; `commands/pause.ts` and `commands/start.ts` declare them. */
import { InterventionError } from "../../exec/interventions.js";
import { pauseTaskAsDelegate } from "../../runtime/delegate-commands.js";
import { pauseTask } from "../../runtime/human.js";
import type { PauseOptions } from "../../runtime/task-commands.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { commandGiver } from "../human-terminal.js";
import { taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export interface PauseFlags {
  note?: string;
  /** `--as <delegate>`: as a delegate this machine declares, not as a person. */
  as?: string;
}

export interface StopTaskFlags extends PauseFlags {
  /** Of `ofs stop` without a task. */
  now?: boolean;
  /** Stop the task also when its running command is lost by it. */
  cutCommand?: boolean;
}

const COMMANDS = {
  pause: { name: "pause", action: "pause a task" },
  stop: { name: "stop", action: "stop a task" },
} as const;

export function pauseAction(
  context: CliContext,
  taskId: string,
  how: "pause" | "stop",
  opts: StopTaskFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    if (opts.now === true)
      throw new InterventionError(
        "--now goes with ofs stop without a task, which stops the runner; ofs stop <task> ends the running step of the task at once without it. Nothing was stopped",
      );
    const giver = commandGiver(context, runtime, COMMANDS[how], opts.as);
    const options: PauseOptions = { how };
    if (opts.note !== undefined) options.note = opts.note;
    if (opts.cutCommand === true) options.cutCommand = true;
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const { task, changed } =
      giver.delegate === undefined
        ? pauseTask(runtime, named, { ...giver, ...options })
        : pauseTaskAsDelegate(runtime, named, { ...giver, ...options });
    const held = task.holds?.find(({ kind }) => kind === "paused");
    const said = `${taskName(task.id, task.ticket)} in ${task.factory.name}`;
    context.io.stdout(
      changed
        ? `${said} is ${held?.message ?? "paused"}\n`
        : `${said} was paused already, so nothing was changed: ${held?.message ?? ""}\n`,
    );
    return EXIT.ok;
  });
}
