/**
 * The task half of `ofs resolve`: `ofs resolve <task> [--commit <sha>] --note "<text>" [--json]`
 * marks a failed or cancelled task as finished by hand (decision 335). The factory half
 * (`ofs resolve <dir>`, the expanded factory) is in `resolve.ts`, which dispatches on the
 * argument; `src/cli/commands/resolve.ts` declares the command.
 */
import { resolveTask, type ResolveOptions } from "../../runtime/resolve.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { resolutionLine } from "../resolution-line.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

/** The flags of the task form, as commander hands them over. */
export interface ResolveTaskFlags {
  note?: string;
  commit?: string;
  json?: boolean;
}

/** Runs `ofs resolve <task>`; a missing `--note` is a usage error before the runtime opens. */
export function resolveTaskAction(
  context: CliContext,
  taskId: string,
  flags: ResolveTaskFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const terminal = humanTerminal(context, runtime, "resolve a task");
    const options: ResolveOptions = { ...terminal, note: flags.note ?? "" };
    if (flags.commit !== undefined) options.commit = flags.commit;
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const task = await resolveTask(runtime, named, options);
    if (flags.json) {
      json(context.io, task);
      return EXIT.ok;
    }
    context.io.stdout(
      `${taskName(task.id, task.ticket)} in ${task.factory.name} is ${task.status} and marked resolved\n`,
    );
    if (task.resolved !== undefined)
      context.io.stdout(`  ${resolutionLine(task.resolved)}\n`);
    return EXIT.ok;
  });
}
