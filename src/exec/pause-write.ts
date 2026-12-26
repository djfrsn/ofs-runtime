/**
 * The writes of `ofs pause`, `ofs stop <task>` and `ofs resume` (docs/execution.md, "A paused task"):
 * one event each. Nothing here checks who gives the command (`src/runtime/human.ts` and
 * `delegate-commands.ts` do); what a reader is told of a pause is in `pause.ts`.
 */
import { noteActor } from "./actor.js";
import { UnknownTaskError } from "./errors.js";
import { newEvent, type PayloadMap } from "./events.js";
import { rootRunId } from "./ids.js";
import { InterventionError, type Who } from "./interventions.js";
import { runningStep } from "./pause.js";
import { stopLosesCommand } from "./pause-cut.js";
import type { TaskPause } from "./pause-record.js";
import { TERMINAL_STATUSES, type Store } from "./store.js";

type Paused = PayloadMap["task.paused"];

const LOST_COMMAND =
  "its command would be stopped halfway and is not run again by itself, because it may have had effects: once the task is resumed it fails with that reason, and ofs retry runs the command again";

/** A stop that would cut a command, and that was not told to: nothing was done. */
class CommandCutError extends InterventionError {
  constructor(taskId: string, stage: string) {
    super(
      `task ${taskId} runs the command of stage ${stage}: ${LOST_COMMAND}. Nothing was stopped. To let the command end and then hold the task: ofs pause ${taskId}. To stop it all the same: ofs stop ${taskId} --cut-command`,
    );
    this.name = "CommandCutError";
  }
}

export interface Pausing extends Who {
  how: Paused["how"];
  note?: string | undefined;
  /** For a stop: whoever gives it was told that the running command is lost. */
  cutCommand?: boolean | undefined;
}

export interface PauseWritten {
  pause: TaskPause;
  /** False when the task was paused already, and nothing was written. */
  changed: boolean;
}

/** What `by`, `channel` and the rest of the fields say of who gave the command. */
function givenBy(who: Who & { note?: string | undefined }) {
  const payload: PayloadMap["task.resumed"] = {
    by: who.by,
    channel: who.channel ?? "api",
  };
  if (who.interactive !== undefined) payload.interactive = who.interactive;
  if (who.note !== undefined && who.note.trim() !== "")
    payload.note = who.note.trim();
  noteActor(payload, who.actor);
  Object.assign(payload, who.delegated);
  return payload;
}

/**
 * Pauses or stops the task. One that is paused already stays as it is, but for a stop while the step
 * that ran at the pause still runs: that one is then cut.
 */
export function pauseTask(
  store: Store,
  taskId: string,
  { how, cutCommand, ...who }: Pausing,
): PauseWritten {
  return store.transaction(() => {
    const task = store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    if (TERMINAL_STATUSES.includes(task.status))
      throw new InterventionError(
        `task ${taskId} is already ${task.status}, so there is nothing to ${how}`,
      );
    const running = runningStep(store, taskId);
    const stands = store.pauses.of(taskId);
    const cuts = how === "stop" && running !== undefined;
    if (stands !== undefined && (!cuts || stands.how === "stop"))
      return { pause: stands, changed: false };
    if (cuts && cutCommand !== true && stopLosesCommand(store, taskId))
      throw new CommandCutError(taskId, running.stage ?? "");
    const payload: Paused = { how, ...givenBy(who) };
    if (running !== undefined) payload.running = running;
    const [event] = store.append(taskId, [newEvent("task.paused", payload)], {
      runId: rootRunId(taskId),
    });
    if (event === undefined) throw new Error("the pause was not logged");
    return { pause: { ...payload, since: event.time }, changed: true };
  });
}

/** Lets a paused or stopped task go on from where it is; the next run continues it. */
export function resumeTask(
  store: Store,
  taskId: string,
  who: Who & { note?: string | undefined },
): void {
  store.transaction(() => {
    const task = store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    if (store.pauses.of(taskId) === undefined)
      throw new InterventionError(
        `task ${taskId} is not paused (it is ${task.status}), so there is nothing to resume`,
      );
    store.append(taskId, [newEvent("task.resumed", givenBy(who))], {
      runId: rootRunId(taskId),
    });
  });
}
