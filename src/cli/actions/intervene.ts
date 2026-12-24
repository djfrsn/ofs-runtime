/** The work of `ofs take` and `ofs note`; `src/cli/commands/take.ts` and `note.ts` declare them. */
import { interventionText } from "../../exec/intervened.js";
import {
  recordNote,
  recordTake,
  type InterventionActor,
  type RecordedIntervention,
} from "../../runtime/intervene.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

interface InterventionFlags {
  /** `--as <delegate>`: record it as a delegate this machine declares. */
  as?: string;
  json?: boolean;
}

export interface TakeFlags extends InterventionFlags {
  branch: string;
  commit?: string;
  text?: string;
}

export interface NoteFlags extends InterventionFlags {
  kind?: string;
}

function actorOf(
  context: CliContext,
  flags: InterventionFlags,
): InterventionActor {
  const actor: InterventionActor = {
    interactive: context.options.interactive ?? process.stdin.isTTY === true,
  };
  if (flags.as !== undefined) actor.delegate = flags.as;
  return actor;
}

/** Prints what was recorded and that the task did not change. */
function report(
  context: CliContext,
  { task, intervention }: RecordedIntervention,
  flags: InterventionFlags,
): number {
  if (flags.json === true) json(context.io, { task: task.id, intervention });
  else
    context.io.stdout(
      `recorded for ${taskName(task.id, task.ticket, task.name)} in ${task.factory.name}: ${interventionText(intervention)}\n  the task is unchanged (${task.status}); see it with: ofs show ${task.id}\n`,
    );
  return EXIT.ok;
}

export function takeAction(
  context: CliContext,
  taskId: string,
  flags: TakeFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const actor = actorOf(context, flags);
    return report(
      context,
      await recordTake(runtime, named, flags, actor),
      flags,
    );
  });
}

export function noteAction(
  context: CliContext,
  taskId: string,
  text: string,
  flags: NoteFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const named = await taskIdOf(runtime, taskId, runtime);
    const note: Parameters<typeof recordNote>[2] = { text };
    if (flags.kind !== undefined) note.kind = flags.kind;
    const actor = actorOf(context, flags);
    return report(context, recordNote(runtime, named, note, actor), flags);
  });
}
