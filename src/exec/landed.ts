/**
 * Whether a task's change is on its target, as far as the task's own log says: the commit it was
 * resolved with, a stage whose accepted outputs say `result: merged`, which a landing writes
 * (docs/delivery.md, "Landing"), or a merge that was recorded or noticed. No forge is asked.
 */
import { isObject, isString } from "../load/json.js";
import type { TaskResolution } from "./resolution.js";
import type { Store } from "./store.js";

/** The stages whose last outputs say that the change merged, the one that said so last at the end. */
export function mergedStages(
  store: Store,
  taskId: string,
): { stage: string; commit?: string }[] {
  const merged = new Map<string, { stage: string; commit?: string }>();
  for (const { stage = "", payload } of store.eventsOf(taskId, [
    "output.accepted",
  ])) {
    merged.delete(stage);
    const { outputs } = payload;
    if (!isObject(outputs) || outputs["result"] !== "merged") continue;
    const commit = outputs["commit"];
    merged.set(
      stage,
      isString(commit) && commit !== "" ? { stage, commit } : { stage },
    );
  }
  return [...merged.values()];
}

/**
 * The commits of the merges recorded since the last retry, the newest first; undefined without a
 * merge. A record that names no commit, as a person's note does not, takes none away.
 */
export function recordedMerge(
  store: Store,
  taskId: string,
): string[] | undefined {
  let merge: string[] | undefined;
  for (const event of store.eventsOf(taskId, [
    "task.intervened",
    "task.retried",
  ])) {
    if (event.type === "task.retried") merge = undefined;
    else if (event.payload.kind === "merge") {
      const commit = event.payload.noticed?.commit;
      merge = [...(commit === undefined ? [] : [commit]), ...(merge ?? [])];
    }
  }
  return merge;
}

/** That a task's change landed, and every commit its log names for it, the newest first. */
export interface Landed {
  commits: string[];
}

/** What the log says of the task's landing; undefined when it records none. */
export function landedOf(
  store: Store,
  { id, resolved }: { id: string; resolved?: TaskResolution | undefined },
): Landed | undefined {
  const stages = mergedStages(store, id).toReversed();
  const merge = recordedMerge(store, id);
  if (
    resolved?.commit === undefined &&
    stages.length === 0 &&
    merge === undefined
  )
    return undefined;
  const commits = [
    resolved?.commit,
    ...stages.map(({ commit }) => commit),
    ...(merge ?? []),
  ].filter((commit) => commit !== undefined);
  return { commits: [...new Set(commits)] };
}
