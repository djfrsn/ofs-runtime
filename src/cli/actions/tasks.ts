/** The work of `ofs tasks`; `src/cli/commands/tasks.ts` declares the command. */
import { chooseFactory, listTasks } from "../../runtime/api.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { RegistryError } from "../../registry/registry.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

export interface TasksFlags {
  factory?: string;
  json?: boolean;
}

export function tasksAction(
  context: CliContext,
  opts: TasksFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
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
      context.io.stdout(`no tasks${factory ? ` in ${factory.name}` : ""}\n`);
    for (const t of tasks) {
      const request = t.request.replace(/\s+/g, " ").trim();
      // A task a person finished by hand stays failed or cancelled and says so (335).
      const status =
        t.resolved === undefined ? t.status : `${t.status} (resolved)`;
      context.io.stdout(
        `${t.id}  ${status.padEnd(12)}  ${t.factory.name}  ${t.createdAt}  ${request.length > 60 ? `${request.slice(0, 59)}…` : request}\n`,
      );
      for (const hold of t.holds ?? [])
        context.io.stdout(`  held: ${hold.message}\n`);
    }
    return EXIT.ok;
  });
}
