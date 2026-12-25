/**
 * What the `watch` of an automation finds now (docs/improve.md, "Loops that start tasks"): the wiring of
 * `src/improve/watch.ts` to the factory's log, its scorers and the clock. It reads only, runs no
 * command and asks no model. The runner loads it for a poll that watches, and for no other.
 */
import { taskWorkspaceSpellings } from "../exec/home.js";
import type { PollRecord } from "../exec/poll-types.js";
import { type Store, TERMINAL_STATUSES } from "../exec/store.js";
import { scorerOptsIn } from "../improve/settings.js";
import {
  extractSignals,
  SIGNAL_EVENT_TYPES,
  type SignalEvent,
} from "../improve/signals.js";
import {
  gradeSignals,
  type WatchItem,
  watchedItems,
} from "../improve/watch.js";
import type { Watch } from "../load/rules/watch.js";
import { findScorer } from "../measure/scorers.js";
import { evidenceUsed } from "./loop-tasks.js";
import { watchWaits, type WatchedFactory } from "./watch-waits.js";

const DAY_MS = 86_400_000;

/** The factory whose log is read, as its files are now. */
interface Watched extends WatchedFactory {
  store: Store;
}

/**
 * The items of the watch: none while it waits. Signals count from `days` back; those of a group
 * the last poll held (`waiting`) from no later than they did then, so that what waits for a task
 * to end does not grow too old meanwhile.
 */
export function watchItems(
  watched: Watched,
  automation: string,
  watch: Watch,
  waiting: PollRecord["waiting"] = {},
): WatchItem[] {
  const { effective, paths, store } = watched;
  if (watchWaits(watched, watch) !== undefined) return [];
  const used = evidenceUsed(store, automation);
  const oldest = store.now() - watch.days * DAY_MS;
  const since = (group: string) =>
    Math.min(oldest, Date.parse(waiting[group] ?? "") || oldest);
  const read = (types: readonly string[]) =>
    store.rawEvents({ types }).map((row): SignalEvent => JSON.parse(row.body));
  const finished = (taskId: string): boolean => {
    const task = store.getTask(taskId);
    return task !== undefined && TERMINAL_STATUSES.includes(task.status);
  };
  if (watch.grades !== undefined) {
    const { slug, rubricDigest } = findScorer(effective, watch.grades);
    const signals = gradeSignals(
      read(["score.recorded"]),
      { slug, rubricDigest, at: watch.at },
      used,
    );
    return watchedItems({ watch, signals, finished, used, since });
  }
  const scorers = Object.entries(effective.loaded.scorers);
  const signals = extractSignals(read(SIGNAL_EVENT_TYPES), {
    improveScorers: new Set(
      scorers.filter(([, s]) => scorerOptsIn(s.data)).map(([slug]) => slug),
    ),
    workspaceOf: (taskId) => taskWorkspaceSpellings(paths, taskId),
  }).filter(({ kind }) => kind === watch.problems);
  return watchedItems({ watch, signals, finished, used, since });
}
