/**
 * What a run gives the git commands made for its task, for the lock files they may meet
 * (`src/registry/git-locks.ts`): each removal is an event of the task, and only the runner that
 * holds the task's lease may remove one.
 */
import type { LockAsk, LockTimes } from "../registry/git-lock-types.js";
import { LeaseLostError } from "./errors.js";
import { newEvent } from "./events.js";
import { rootRunId } from "./ids.js";
import type { Store } from "./store.js";

export function lockAsk(
  store: Store,
  run: { taskId: string; owner: string; signal: AbortSignal },
  times: Partial<LockTimes> | undefined,
): LockAsk {
  const { taskId, owner, signal } = run;
  return {
    signal,
    times,
    removing: (removed) =>
      store.transaction(() => {
        if (store.leaseOwner(taskId)?.owner !== owner)
          throw new LeaseLostError(taskId);
        const event = newEvent("workspace.lock_removed", removed);
        store.append(taskId, [event], { runId: rootRunId(taskId) });
      }),
  };
}
