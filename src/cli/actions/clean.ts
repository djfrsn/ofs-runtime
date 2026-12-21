/** The work of `ofs clean`; `src/cli/commands/clean.ts` declares the command. */
import { cleanTasks } from "../../runtime/clean.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

/** Which tasks to clean, as `cleanTasks` takes it. */
type CleanSelection = Parameters<typeof cleanTasks>[1];

export interface CleanFlags {
  finished?: boolean;
  force?: boolean;
  json?: boolean;
}

export function cleanAction(
  context: CliContext,
  taskId: string | undefined,
  opts: CleanFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const selection: CleanSelection = {};
    // A task id, or a ticket key of the factory the current directory chooses (D-key-2).
    if (taskId !== undefined)
      selection.taskId = await taskIdOf(runtime, taskId, runtime);
    if (opts.finished) selection.finished = true;
    if (opts.force) selection.force = true;
    const cleaned = await cleanTasks(runtime, selection);
    const failed = cleaned.some((c) =>
      c.worktrees.some((w) => w.result === "failed"),
    );
    if (opts.json) {
      json(io, cleaned);
      return failed ? EXIT.failed : EXIT.ok;
    }
    if (cleaned.length === 0) io.stdout("nothing to clean\n");
    for (const { task, worktrees } of cleaned) {
      io.stdout(
        `${taskName(task.id, task.ticket)} in ${task.factory.name} (${task.status})\n`,
      );
      if (worktrees.length === 0) io.stdout("  no worktrees\n");
      for (const w of worktrees) {
        const what =
          w.result === "removed"
            ? `removed worktree ${w.path}; branch ${w.branch} kept`
            : w.result === "absent"
              ? `worktree already removed; branch ${w.branch} kept`
              : `kept worktree ${w.path}: ${w.reason ?? ""}`;
        io.stdout(`  ${w.repository}: ${what}\n`);
      }
    }
    if (cleaned.length > 0)
      io.stdout(
        "the state and the log of each task are kept (ofs show, ofs log)\n",
      );
    return failed ? EXIT.failed : EXIT.ok;
  });
}
