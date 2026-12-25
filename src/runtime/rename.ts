/**
 * `ofs rename`: a task's friendly name, changed after its start. A name is a label for people and
 * changes nothing a task does, so whoever may start a task may do it, an agent too, for a task in
 * any state (1016). One `task.renamed` is appended and nothing else is written.
 */
import { LABEL_LOG_TYPES, taskLabels } from "../deliver/state.js";
import type { Actor } from "../exec/actor.js";
import { newEvent, type PayloadMap } from "../exec/events.js";
import { rootRunId } from "../exec/ids.js";
import { renameProblem } from "../exec/task-name.js";
import {
  LookupError,
  locateTask,
  taskSummary,
  type TaskSummary,
} from "./records.js";
import type { Runtime } from "./runtime.js";

/** Who renames, and whether it was in an interactive terminal, when that is known. */
export interface Renamer {
  actor: Actor;
  interactive?: boolean;
}

export interface RenamedTask {
  task: TaskSummary;
  /** False when the task already had this name, or none to take away: nothing was written. */
  renamed: boolean;
}

/**
 * Names the task `named` (its id or its ticket key) `name`; a blank name takes the name away. A
 * name that `ofs run --name` would refuse is refused in the same words.
 */
export function renameTask(
  runtime: Runtime,
  named: string,
  name: string,
  { actor, interactive }: Renamer,
): RenamedTask {
  const problem = renameProblem(name);
  if (problem !== undefined) throw new LookupError(`name: ${problem}`);
  const { entry, store, task } = locateTask(runtime, named);
  const given = name.trim();
  const payload: PayloadMap["task.renamed"] = {
    by: actor.kind === "person" ? "human" : actor.kind,
    channel: actor.via,
    actor,
  };
  if (given !== "") payload.name = given;
  if (interactive !== undefined) payload.interactive = interactive;
  const renamed = store.transaction(() => {
    const now = taskLabels(store.eventsOf(task.id, LABEL_LOG_TYPES));
    // The same words given as a name are one: what was made from the request only stood in for it.
    const stoodIn = now.standIn === true && payload.name !== undefined;
    if (now.name === payload.name && !stoodIn) return false;
    store.append(task.id, [newEvent("task.renamed", payload)], {
      runId: rootRunId(task.id),
    });
    return true;
  });
  return {
    task: taskSummary(entry, store.getTask(task.id) ?? task, store),
    renamed,
  };
}
