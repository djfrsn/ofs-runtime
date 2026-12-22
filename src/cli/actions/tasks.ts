/**
 * The work of `ofs tasks`; `src/cli/commands/tasks.ts` declares the command. The columns are the
 * task id, its ticket key (empty when it has none), the status, the factory, the time it was
 * created and the first line of the request.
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

/** How wide the ticket column is at least: enough for a key such as `0.2.5-2`. */
const TICKET_WIDTH = 12;

/**
 * The ticket column of one row: the key in full, padded to the column's width, or spaces when the
 * task has none. A long key widens its own row rather than being cut: a cut key could stand for
 * two different keys and could not be typed back into a command that takes one.
 */
function ticketColumn(ticket: string | undefined): string {
  return (ticket ?? "").padEnd(TICKET_WIDTH);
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
        `${t.id}  ${ticketColumn(t.ticket)}  ${status.padEnd(12)}  ${t.factory.name}  ${t.createdAt}  ${request.length > 60 ? `${request.slice(0, 59)}…` : request}\n`,
      );
      for (const hold of t.holds ?? [])
        context.io.stdout(`  held: ${hold.message}\n`);
    }
    return EXIT.ok;
  });
}
