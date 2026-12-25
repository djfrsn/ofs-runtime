/**
 * The work of `ofs log`; `src/cli/commands/log.ts` declares the command.
 *
 * The text has a header with the task's id and name, its factory and its ticket key, so a reader
 * who looked the task up by key sees which task they got. `--json` has none: its lines are the
 * events as stored, and `task.created` carries the name and the key among them. Alone the grade of
 * a scorer that is not validated is left out, in both (docs/measure.md, "Hidden until validated").
 */
import { taskLabels } from "../../deliver/state.js";
import type { TaskTrigger } from "../../exec/event-payloads.js";
import { mayHoldGrades } from "../../exec/given-grades.js";
import { renderLogJsonl, renderLogText } from "../../exec/log.js";
import { readTaskLog } from "../../runtime/read.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";
import { loopText } from "./started-by.js";

export interface LogFlags {
  json?: boolean;
}

/** What the automation started the task for: its schedule, somebody's request, or an item. */
function startedFor({ key, by }: TaskTrigger): string {
  if (by === "schedule") return `its schedule due ${key}`;
  return by === "asked" ? `asked for ${key}` : `item ${JSON.stringify(key)}`;
}

/** The log as it is printed: a hidden grade is in the stored one and not here. */
async function readable(runtime: Runtime, taskId: string) {
  const log = readTaskLog(runtime, taskId);
  // Only the log of a task that was scored, or given the grades of others, needs the scorers.
  const graded = log.events.some(
    (e) =>
      e.type.startsWith("score.") ||
      e.type === "task.from_proposal" ||
      (e.type === "task.created" && mayHoldGrades(e.payload.request)),
  );
  if (!graded) return log;
  const { shownTaskLog } = await import("../../runtime/shown-log.js");
  return shownTaskLog(runtime, log.taskId);
}

export function logAction(
  context: CliContext,
  taskId: string,
  opts: LogFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const log = await readable(
      runtime,
      await taskIdOf(runtime, taskId, runtime),
    );
    const { events } = log;
    if (opts.json) {
      context.io.stdout(renderLogJsonl(events));
      return EXIT.ok;
    }
    const { ticket, name } = taskLabels(events);
    const created = events.find((e) => e.type === "task.created");
    const trigger =
      created?.type === "task.created" ? created.payload.trigger : undefined;
    context.io.stdout(
      `task ${log.taskId}${name === undefined ? "" : ` "${name}"`} in ${log.factory.name}${ticket === undefined ? "" : ` (ticket ${ticket})`}${trigger === undefined ? "" : ` (started by automation ${trigger.automation}${loopText(trigger)}, ${startedFor(trigger)})`}\n`,
    );
    context.io.stdout(renderLogText(events));
    return EXIT.ok;
  });
}
