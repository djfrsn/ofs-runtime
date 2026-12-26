/**
 * What a stop of a task would lose. Apart from `pause.ts`, because it reads the factory's files, and
 * the commands that only show a task load none of that.
 */
import { startedWithoutEnd } from "./command-stage.js";
import { runSettings } from "./config.js";
import { factoryCopy } from "./factory-copy.js";
import { factoryState } from "./factory-digest.js";
import { BlueprintIndex } from "./graph.js";
import { leaseHeld } from "./lease.js";
import { workEvents } from "./rounds.js";
import type { Store } from "./store.js";

/** Whether the factory the task runs under declares the command of the stage safe to run again. */
function runsAgain(store: Store, taskId: string, stage: string): boolean {
  const { digest } = factoryState(store, taskId);
  try {
    const blueprint =
      digest === undefined ? undefined : factoryCopy(store, digest)?.blueprint;
    if (blueprint === undefined) return false;
    return (
      runSettings(new BlueprintIndex(blueprint).stage(stage))?.rerun === true
    );
  } catch {
    // A copy this version cannot read: the person is told of the worse case.
    return false;
  }
}

/**
 * Whether a stop now would cut a command that does not run again by itself (docs/execution.md, "A
 * command stage"): the command of a stage has begun, and its factory does not declare
 * `x-ofs.run.rerun`.
 */
export function stopLosesCommand(store: Store, taskId: string): boolean {
  if (!leaseHeld(store, taskId)) return false;
  const { phase } = store.getPosition(taskId);
  return (
    phase.kind === "command" &&
    startedWithoutEnd(workEvents(store, taskId), phase.stage, phase.visit) &&
    !runsAgain(store, taskId, phase.stage)
  );
}
