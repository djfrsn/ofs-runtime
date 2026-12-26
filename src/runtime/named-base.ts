/**
 * Which branch a task's work goes to, as its log and its factory's files name it. Apart from
 * `target-branch.ts`, which looks in a checkout, so that the control room can read it.
 */
import { declaredBase } from "../deliver/declared-base.js";
import { TARGET_LOG_TYPES, taskOnto, taskTarget } from "../deliver/state.js";
import type { OfsEvent } from "../exec/events.js";
import { factoryCopy } from "../exec/factory-copy.js";
import { type DigestedFactory, factoryState } from "../exec/factory-digest.js";
import type { Store } from "../exec/store.js";

/** The runtime's copy of the factory's files the task ran under, when there is one. */
export function filesOf(
  store: Store,
  taskId: string,
): DigestedFactory | undefined {
  const { digest } = factoryState(store, taskId);
  return digest === undefined ? undefined : factoryCopy(store, digest);
}

/** The events `namedBase` reads. */
export const BASE_LOG_TYPES = [
  ...TARGET_LOG_TYPES,
  "deliver.pull_request",
  "deliver.synced",
] as const;

/**
 * The branch the task's work goes to, when something names it: its own
 * (`taskTarget`), else the one its last delivery or target sync recorded, else the one its factory's files declare. Not the branch of the task it
 * was started on top of: that one is itself on its way to the default branch.
 */
export function namedBase(
  files: DigestedFactory | undefined,
  events: readonly OfsEvent[],
): string | undefined {
  const own = taskTarget(events);
  if (own !== undefined) return own;
  let recorded: string | undefined;
  for (const event of events)
    if (
      event.type === "deliver.pull_request" ||
      event.type === "deliver.synced"
    )
      recorded = event.payload.base ?? recorded;
  if (recorded !== undefined && recorded !== taskOnto(events)?.branch)
    return recorded;
  return declaredBase(files?.blueprint?.root);
}
