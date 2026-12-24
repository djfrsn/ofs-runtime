/**
 * The task half of `ofs resolve`: `ofs resolve <task> [--commit <sha>] --note "<text>"
 * [--as <delegate>] [--json]` marks a failed or cancelled task as finished by hand (decision 335).
 * The factory half (`ofs resolve <dir>`, the expanded factory) is in `resolve.ts`, which dispatches
 * on the argument; `src/cli/commands/resolve.ts` declares the command.
 */
import { resolveTaskAsDelegate } from "../../runtime/delegate-commands.js";
import { resolveTask, type ResolvedWork } from "../../runtime/resolve.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { asDelegateText, commandGiver } from "../human-terminal.js";
import { resolutionLine } from "../resolution-line.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

const COMMAND = { name: "resolve", action: "resolve a task" } as const;

/** The flags of the task form, as commander hands them over. */
export interface ResolveTaskFlags {
  note?: string;
  commit?: string;
  json?: boolean;
  /** `--as <delegate>`: resolve as a delegate this machine declares, not as a person. */
  as?: string;
}

/** Runs `ofs resolve <task>`; a missing `--note` is a usage error before anything is written. */
export function resolveTaskAction(
  context: CliContext,
  taskId: string,
  flags: ResolveTaskFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const giver = commandGiver(context, runtime, COMMAND, flags.as);
    const work: ResolvedWork = { note: flags.note ?? "" };
    if (flags.commit !== undefined) work.commit = flags.commit;
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const task = await (giver.delegate === undefined
      ? resolveTask(runtime, named, { ...giver, ...work })
      : resolveTaskAsDelegate(runtime, named, { ...giver, ...work }));
    if (flags.json) {
      json(context.io, task);
      return EXIT.ok;
    }
    context.io.stdout(
      `${taskName(task.id, task.ticket)} in ${task.factory.name} is ${task.status} and marked resolved${asDelegateText(flags.as)}\n`,
    );
    if (task.resolved !== undefined)
      context.io.stdout(`  ${resolutionLine(task.resolved)}\n`);
    return EXIT.ok;
  });
}
