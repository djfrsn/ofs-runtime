/**
 * A person, or a delegate of one, moves a task to the factory's present files (`ofs accept`,
 * D-own-files-1). Kept apart from `factory-digest.ts`, which the read API and the control room
 * import: only the human channel (`src/runtime/human.ts`) and the delegate path
 * (`src/runtime/delegate-accept.ts`) reach this module.
 */
import { noteActor } from "./actor.js";
import { UnknownTaskError } from "./errors.js";
import { newEvent, type PayloadMap } from "./events.js";
import { factoryCopy } from "./factory-copy.js";
import { factoryState, shortDigest } from "./factory-digest.js";
import { rootRunId } from "./ids.js";
import { InterventionError, type Who } from "./interventions.js";
import { recordedStates } from "./state-definitions.js";
import { TERMINAL_STATUSES, type Store } from "./store.js";

/** Who accepts: a person, or a delegate with the entry of its `accept` list that allows it. */
export interface Accepter extends Who {
  delegate?: string;
  rule?: { factory: string };
}

/**
 * Records that `who` accepts `digest`, the factory as its files are now, for the task: from
 * the next run it runs under it. Refuses a task that has finished, and one that already runs
 * under `digest`.
 */
export function acceptFactory(
  store: Store,
  taskId: string,
  digest: string,
  who: Accepter,
): PayloadMap["factory.accepted"] {
  return store.transaction(() => {
    const task = store.getTask(taskId);
    if (!task) throw new UnknownTaskError(taskId);
    if (TERMINAL_STATUSES.includes(task.status))
      throw new InterventionError(`task ${taskId} is already ${task.status}`);
    const state = factoryState(store, taskId);
    if (state.digest === digest)
      throw new InterventionError(
        `task ${taskId} already runs under the factory as its files are now (digest ${shortDigest(digest)}); there is nothing to accept`,
      );
    const payload: PayloadMap["factory.accepted"] = {
      digest,
      by: who.by,
      channel: who.channel ?? "api",
    };
    const states = recordedStates(factoryCopy(store, digest)?.ext ?? {});
    if (states !== undefined) payload.states = states;
    if (state.digest !== undefined) payload.from = state.digest;
    if (who.interactive !== undefined) payload.interactive = who.interactive;
    if (who.delegate !== undefined) payload.delegate = who.delegate;
    if (who.rule !== undefined) payload.rule = { ...who.rule };
    noteActor(payload, who.actor);
    store.append(taskId, [newEvent("factory.accepted", payload)], {
      runId: rootRunId(taskId),
    });
    return payload;
  });
}
