/**
 * The work of `ofs tasks`; `src/cli/commands/tasks.ts` declares the command. The columns are the
 * task id, its name (its ticket key when it has no name, empty when it has neither), the status,
 * the factory, the time it was created and the first line of the request.
 */
import { chooseFactory } from "../../runtime/choose-factory.js";
import { listTasks } from "../../runtime/read.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { RegistryError } from "../../registry/registry.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

export interface TasksFlags {
  factory?: string;
  /** `--ticket <key>`: only the tasks that carry exactly this ticket key. */
  ticket?: string;
  json?: boolean;
}

/** How wide the label column is at least: enough for a key such as `0.2.5-2`. */
const LABEL_WIDTH = 12;

/**
 * The label column of one row: the task's name with its ticket key behind it, the key alone when
 * it has no name, or spaces when it has neither, padded to the column's width. A long label widens
 * its own row rather than being cut: a cut key could stand for two different keys and could not be
 * typed back into a command that takes one.
 */
function labelColumn(task: { name?: string; ticket?: string }): string {
  const { name, ticket } = task;
  const label =
    name !== undefined && ticket !== undefined
      ? `${name} (${ticket})`
      : (name ?? ticket ?? "");
  return label.padEnd(LABEL_WIDTH);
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
    const filter: Parameters<typeof listTasks>[1] = {};
    if (factory !== undefined) filter.factory = factory;
    if (opts.ticket !== undefined) filter.ticket = opts.ticket;
    const tasks = listTasks(runtime, filter);
    if (opts.json) {
      json(context.io, tasks);
      return EXIT.ok;
    }
    if (tasks.length === 0) {
      const where = factory ? ` in ${factory.name}` : "";
      const key =
        opts.ticket === undefined ? "" : ` with the ticket key ${opts.ticket}`;
      context.io.stdout(`no tasks${where}${key}\n`);
    }
    for (const t of tasks) {
      const request = t.request.replace(/\s+/g, " ").trim();
      // A task a person finished by hand stays failed or cancelled and says so (335).
      const status =
        t.resolved === undefined ? t.status : `${t.status} (resolved)`;
      context.io.stdout(
        `${t.id}  ${labelColumn(t)}  ${status.padEnd(12)}  ${t.factory.name}  ${t.createdAt}  ${request.length > 60 ? `${request.slice(0, 59)}…` : request}\n`,
      );
      context.io.stdout(underLines(t));
    }
    return EXIT.ok;
  });
}

/** The lines under a task's row: what a waiting command waits for, and what holds the task. */
function underLines(t: {
  waiting?: string;
  holds?: { message: string }[];
}): string {
  const lines = (t.holds ?? []).map((hold) => `  held: ${hold.message}\n`);
  if (t.waiting !== undefined) lines.unshift(`  waiting: ${t.waiting}\n`);
  return lines.join("");
}
