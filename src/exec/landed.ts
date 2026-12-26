/**
 * Whether a task's change is on its target, as far as the task's own log says: the commit it was
 * resolved with, a stage whose accepted outputs say `result: merged`, which a landing writes
 * (docs/delivery.md, "Landing"), or a merge that was recorded or noticed. No forge is asked.
 */
import { isObject, isString } from "../load/json.js";
import type { EventOf } from "./events.js";
import type { TaskResolution } from "./resolution.js";
import type { Store } from "./store.js";

/**
 * The stages whose last outputs say that the change merged, the one that said so last at the end;
 * none from before the task was opened again.
 */
export function mergedStages(
  store: Store,
  taskId: string,
): { stage: string; commit?: string }[] {
  const merged = new Map<string, { stage: string; commit?: string }>();
  for (const event of store.eventsOf(taskId, [
    "output.accepted",
    "task.reopened",
  ])) {
    if (event.type === "task.reopened") {
      merged.clear();
      continue;
    }
    const { stage = "", payload } = event;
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
 * The commits of the merges recorded since the last retry or since the task was opened again, the
 * newest first; undefined without a merge. A record that names no commit, as a person's note does not, takes none away.
 */
export function recordedMerge(
  store: Store,
  taskId: string,
): string[] | undefined {
  let merge: string[] | undefined;
  for (const event of store.eventsOf(taskId, [
    "task.intervened",
    "task.reopened",
    "task.retried",
  ])) {
    if (event.type !== "task.intervened") merge = undefined;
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

/** What the rounds before this one landed, and the pull requests they delivered. */
export interface EarlierLandings extends Landed {
  /** The last of the rounds that landed. */
  round: number;
  pulls: { number: number; url: string }[];
}

/** The commit one event says the change landed with, "" when it names none; undefined for no landing. */
function landingIn(
  event: EventOf<"output.accepted" | "task.intervened" | "task.resolved">,
): string | undefined {
  if (event.type === "task.resolved") return event.payload.commit;
  if (event.type === "task.intervened")
    return event.payload.kind === "merge"
      ? (event.payload.noticed?.commit ?? "")
      : undefined;
  const { outputs } = event.payload;
  if (!isObject(outputs) || outputs["result"] !== "merged") return undefined;
  const commit = outputs["commit"];
  return isString(commit) ? commit : "";
}

/** Each round before this one that landed, the newest first. */
function landedRounds(store: Store, taskId: string): EarlierLandings[] {
  const landed: EarlierLandings[] = [];
  let now: EarlierLandings = { round: 1, commits: [], pulls: [] };
  let any = false;
  for (const event of store.eventsOf(taskId, [
    "output.accepted",
    "task.intervened",
    "task.resolved",
    "task.reopened",
    "deliver.pull_request",
  ])) {
    if (event.type === "task.reopened") {
      if (any) landed.unshift(now);
      any = false;
      now = { round: event.payload.round, commits: [], pulls: [] };
    } else if (event.type === "deliver.pull_request") {
      const { number, url } = event.payload;
      now.pulls = [{ number, url }];
    } else {
      const commit = landingIn(event);
      if (commit === undefined) continue;
      any = true;
      if (commit !== "") now.commits.unshift(commit);
    }
  }
  return landed;
}

/**
 * What the rounds before this one landed, the newest first: it stays the task's, whatever became of
 * the round after it (docs/execution.md, "Rounds"). Undefined for a task whose earlier rounds
 * landed nothing.
 */
export function earlierLandings(
  store: Store,
  taskId: string,
): EarlierLandings | undefined {
  const landed = landedRounds(store, taskId);
  const [last] = landed;
  if (last === undefined) return undefined;
  return {
    round: last.round,
    commits: [...new Set(landed.flatMap(({ commits }) => commits))],
    pulls: landed.flatMap(({ pulls }) => pulls),
  };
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

/**
 * What the task landed: in the round it is in, else in the last one that landed before. A merged
 * change can be checked, and can have caused a problem, whatever became of the round after it. When
 * the log names no commit for the last landing there is none here: an earlier one is another change.
 * `round` is there for a landing of an earlier round than the task's present one.
 */
export function everLanded(
  store: Store,
  task: Parameters<typeof landedOf>[1],
): (Landed & { round?: number }) | undefined {
  return landedOf(store, task) ?? landedRounds(store, task.id)[0];
}
