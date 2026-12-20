import { chooseFactory, listTasks } from "../../runtime/api.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { RegistryError } from "../../registry/registry.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

/**
 * `ofs tasks [--factory F] [--json]`: the tasks of the factory chosen by `--factory` or the
 * current directory; of every factory when the current directory chooses none.
 */
export const tasksCommand: CliCommand = {
  register(program, context) {
    program
      .command("tasks")
      .description("List tasks (of one factory, or of all when none is chosen)")
      .option("--factory <factory>", "factory name, id or path")
      .option("--json", "print as JSON")
      .action((opts: { factory?: string; json?: boolean }) =>
        withRuntime(context, async (runtime) => {
          let factory: RegisteredFactory | undefined;
          if (opts.factory !== undefined)
            factory = await chooseFactory(runtime, opts.factory);
          else {
            try {
              factory = await chooseFactory(runtime);
            } catch (error) {
              if (!(error instanceof RegistryError)) throw error;
            }
          }
          const tasks = listTasks(runtime, factory ? { factory } : {});
          if (opts.json) {
            json(context.io, tasks);
            return EXIT.ok;
          }
          if (tasks.length === 0)
            context.io.stdout(
              `no tasks${factory ? ` in ${factory.name}` : ""}\n`,
            );
          for (const t of tasks) {
            const request = t.request.replace(/\s+/g, " ").trim();
            // A task a person finished by hand stays failed or cancelled and says so (335).
            const status =
              t.resolved === undefined ? t.status : `${t.status} (resolved)`;
            context.io.stdout(
              `${t.id}  ${status.padEnd(12)}  ${t.factory.name}  ${t.createdAt}  ${request.length > 60 ? `${request.slice(0, 59)}…` : request}\n`,
            );
            if (t.waitingForSlot !== undefined)
              context.io.stdout(
                `  waiting for a slot: ${t.waitingForSlot.message}\n`,
              );
            for (const hold of t.holds ?? [])
              context.io.stdout(`  held: ${hold.message}\n`);
          }
          return EXIT.ok;
        }),
      );
  },
};
