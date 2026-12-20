import { chooseFactory, listTasks } from "../../runtime/api.js";
import type { RegisteredFactory } from "../../registry/config.js";
import { RegistryError } from "../../registry/registry.js";
import type { CliCommand } from "../context.js";
import { EXIT } from "../exit.js";
import { json, withRuntime } from "../shared.js";

/** How wide the ticket column is: enough for a key such as `0.2.5-2`, cut when longer. */
const TICKET_WIDTH = 12;

/** The ticket column of one row: the key, cut to the column's width, or spaces when it has none. */
function ticketColumn(ticket: string | undefined): string {
  if (ticket === undefined) return " ".repeat(TICKET_WIDTH);
  return ticket.length > TICKET_WIDTH
    ? `${ticket.slice(0, TICKET_WIDTH - 1)}…`
    : ticket.padEnd(TICKET_WIDTH);
}

/**
 * `ofs tasks [--factory F] [--ticket K] [--json]`: the tasks of the factory chosen by `--factory`
 * or the current directory; of every factory when the current directory chooses none. `--ticket`
 * keeps only the tasks that carry that ticket key.
 */
export const tasksCommand: CliCommand = {
  register(program, context) {
    program
      .command("tasks")
      .description("List tasks (of one factory, or of all when none is chosen)")
      .option("--factory <factory>", "factory name, id or path")
      .option(
        "--ticket <key>",
        "only the tasks that carry this ticket key (several tasks may carry one key)",
      )
      .option("--json", "print as JSON")
      .action((opts: { factory?: string; ticket?: string; json?: boolean }) =>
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
              opts.ticket === undefined
                ? ""
                : ` with the ticket key ${opts.ticket}`;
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
        }),
      );
  },
};
