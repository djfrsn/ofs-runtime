/**
 * The work of `ofs tasks`; `src/cli/commands/tasks.ts` declares the command. The columns are the
 * task id, its name (its ticket key when it has no name, empty when it has neither), the status,
 * the factory, the time it was created and the first line of the request.
 */
import { nearMatchText } from "../../exec/resolution.js";
import { statesLine } from "../../exec/states-text.js";
import { chooseFactory } from "../../runtime/choose-factory.js";
import { TERMINAL_STATUSES } from "../../exec/store.js";
import { listTasks, type TaskSummary } from "../../runtime/read.js";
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

/**
 * A running task may wait for the machine's work pool: its `waiting` field says so. The pool is
 * read only when a task runs, so the command loads none of it on a quiet home.
 */
async function addPoolWaits(
  tasks: ReturnType<typeof listTasks>,
  home: string,
): Promise<void> {
  if (!tasks.some((t) => t.status === "running")) return;
  const { poolWaits } = await import("../../runtime/work-status.js");
  const waits = poolWaits(home);
  for (const task of tasks) {
    const waiting = waits.get(task.id);
    if (task.status === "running" && waiting !== undefined)
      task.waiting = waiting;
  }
}

/** The status, and beside it what it does not say: that the task is paused, or was finished by hand. */
function statusText(t: TaskSummary): string {
  const pause = t.holds?.find((hold) => hold.pause !== undefined)?.pause;
  if (pause !== undefined)
    return `${t.status} (${pause.pausing === true ? "pausing" : "paused"})`;
  // A task a person finished by hand stays failed or cancelled and says so (335).
  return t.resolved === undefined ? t.status : `${t.status} (resolved)`;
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
    await addPoolWaits(tasks, runtime.home);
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
      context.io.stdout(
        `${t.id}  ${labelColumn(t)}  ${statusText(t).padEnd(12)}  ${t.factory.name}  ${t.createdAt}  ${request.length > 60 ? `${request.slice(0, 59)}…` : request}\n`,
      );
      context.io.stdout(underLines(t));
    }
    return EXIT.ok;
  });
}

/**
 * The lines under a task's row: that it goes first, what a waiting command waits for, how far it is
 * in the states of its factory, what holds the task, and the near match that waits for an answer. A finished task waits for nothing, so it
 * goes before nobody.
 */
function underLines(t: TaskSummary): string {
  const lines = (t.holds ?? []).map((hold) => `  held: ${hold.message}\n`);
  if (t.nearMatch !== undefined)
    lines.push(
      `  near match: ${nearMatchText(t.nearMatch)} (ofs show ${t.id})\n`,
    );
  const states = statesLine(t.states);
  if (states !== undefined) lines.unshift(`  state: ${states}\n`);
  if (t.waiting !== undefined) lines.unshift(`  waiting: ${t.waiting}\n`);
  if (t.trigger?.urgent === true && !TERMINAL_STATUSES.includes(t.status))
    lines.unshift("  goes first\n");
  return lines.join("");
}
