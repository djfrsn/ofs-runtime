/** The work of `ofs clean`; `src/cli/commands/clean.ts` declares the command. */
import { cleanTasks, type CleanedTask } from "../../runtime/clean.js";
import { sizeText } from "../../runtime/scratch.js";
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

/** What became of the task's scratch folder; nothing for a task that had none. */
function scratchLine({ scratch }: CleanedTask): string {
  if (scratch === undefined) return "";
  return scratch.result === "removed"
    ? `  removed scratch folder ${scratch.path} (${sizeText(scratch.bytes)})\n`
    : `  kept scratch folder ${scratch.path}: ${scratch.reason ?? ""}\n`;
}

/** What became of the task's worktrees. */
function worktreeLines({ worktrees, held }: CleanedTask): string[] {
  if (held === true)
    return [
      "  held by a live process (the steps of its end may still run): nothing was removed\n",
    ];
  if (worktrees.length === 0) return ["  no worktrees\n"];
  return worktrees.map((w) => {
    const what =
      w.result === "removed"
        ? `removed worktree ${w.path}; branch ${w.branch} kept`
        : w.result === "absent"
          ? `worktree already removed; branch ${w.branch} kept`
          : `kept worktree ${w.path}: ${w.reason ?? ""}`;
    return `  ${w.repository}: ${what}\n`;
  });
}

export function cleanAction(
  context: CliContext,
  taskId: string | undefined,
  opts: CleanFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const selection: CleanSelection = {};
    // A task id, or a ticket key of the factory the current directory chooses (403).
    if (taskId !== undefined)
      selection.taskId = await taskIdOf(runtime, taskId, runtime);
    if (opts.finished) selection.finished = true;
    if (opts.force) selection.force = true;
    const cleaned = await cleanTasks(runtime, selection);
    const failed = cleaned.some((c) =>
      [...c.worktrees, c.scratch].some((w) => w?.result === "failed"),
    );
    if (opts.json) {
      json(io, cleaned);
      return failed ? EXIT.failed : EXIT.ok;
    }
    if (cleaned.length === 0) io.stdout("nothing to clean\n");
    for (const one of cleaned) {
      const { task } = one;
      io.stdout(
        `${taskName(task.id, task.ticket)} in ${task.factory.name} (${task.status})\n`,
      );
      for (const line of worktreeLines(one)) io.stdout(line);
      io.stdout(scratchLine(one));
    }
    if (cleaned.length > 0)
      io.stdout(
        "the state and the log of each task are kept (ofs show, ofs log)\n",
      );
    return failed ? EXIT.failed : EXIT.ok;
  });
}
