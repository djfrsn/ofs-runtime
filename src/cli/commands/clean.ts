import { cleanTasks } from "../../runtime/clean.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

/** Which tasks to clean, as `cleanTasks` takes it. */
type CleanSelection = Parameters<typeof cleanTasks>[1];

/** `ofs clean [<task> | --finished] [--force] [--json]` */
export const cleanCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("clean")
      .description(
        "Remove the worktrees of finished tasks (branches, state and log are kept)",
      )
      .argument(
        "[task]",
        "a completed, failed or cancelled task: its id, or a ticket key only one task carries",
      )
      .option(
        "--finished",
        "every completed, failed and cancelled task of every factory",
      )
      .option("--force", "also remove worktrees with uncommitted changes")
      .option("--json", "print the result as JSON")
      .action(
        (
          taskId: string | undefined,
          opts: { finished?: boolean; force?: boolean; json?: boolean },
        ) =>
          withRuntime(context, async (runtime) => {
            const selection: CleanSelection = {};
            if (taskId !== undefined) selection.taskId = taskId;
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
                `task ${task.id} in ${task.factory.name} (${task.status})\n`,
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
          }),
      );
  },
};
