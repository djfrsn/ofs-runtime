/** The work of `ofs note` and of its old spelling `ofs take`; `src/cli/commands` declares them. */
import { interventionText } from "../../exec/intervened.js";
import { InterventionError } from "../../exec/interventions.js";
import {
  recordNote,
  recordTake,
  type InterventionActor,
  type RecordedIntervention,
} from "../../runtime/intervene.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { oldSpelling } from "../old-spelling.js";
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
  /** Of `--kind take`: the branch the work was taken to, and the commit that was taken. */
  branch?: string;
  commit?: string;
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
  oldSpelling(
    context.io,
    "ofs take",
    'ofs note <task> ["<why>"] --kind take --branch <name> [--commit <sha>]',
  );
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
  text: string | undefined,
  flags: NoteFlags,
): Promise<void> {
  const { kind, branch, commit } = flags;
  return withRuntime(context, async (runtime) => {
    const named = await taskIdOf(runtime, taskId, runtime);
    const actor = actorOf(context, flags);
    if (kind === "take" && branch !== undefined) {
      const take: Parameters<typeof recordTake>[2] = { branch };
      if (commit !== undefined) take.commit = commit;
      if (text !== undefined) take.text = text;
      return report(
        context,
        await recordTake(runtime, named, take, actor),
        flags,
      );
    }
    if (kind !== "take" && (branch ?? commit) !== undefined)
      throw new InterventionError(
        "--branch and --commit say what was taken: they need --kind take",
      );
    const note: Parameters<typeof recordNote>[2] = { text: text ?? "" };
    if (kind !== undefined) note.kind = kind;
    return report(context, recordNote(runtime, named, note, actor), flags);
  });
}
