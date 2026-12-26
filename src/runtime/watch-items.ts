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
  type GradesTrusted,
  type WatchItem,
  watchedItems,
} from "../improve/watch.js";
import { ANY_PROBLEM, type Watch } from "../load/rules/watch.js";
import { findScorer } from "../measure/scorers.js";
import { scorersIn } from "../measure/standing.js";
import { GradeVeil } from "../measure/veil.js";
import { evidenceUsed } from "./loop-tasks.js";
import type { WatchedFactory } from "./watch-waits.js";

const DAY_MS = 86_400_000;

/** The factory whose log is read, as its files are now. */
interface Watched extends WatchedFactory {
  store: Store;
}

/**
 * The items of the watch: none of a scorer that is not validated. Signals count from `days` back; those of a group
 * the last poll held (`waiting`) from no later than they did then, so that what waits for a task
 * to end does not grow too old meanwhile. The events of `answered` count no more either: for a loop
 * that has improvements proposed, those another proposal has dealt with.
 */
export function watchItems(
  watched: Watched,
  automation: string,
  watch: Watch,
  waiting: PollRecord["waiting"] = {},
  answered: readonly string[] = [],
): WatchItem[] {
  const { effective, paths, store } = watched;
  const used = evidenceUsed(store, automation);
  for (const id of answered) used.add(id);
  const oldest = store.now() - watch.days * DAY_MS;
  const since = (group: string) =>
    Math.min(oldest, Date.parse(waiting[group] ?? "") || oldest);
  const read = (types: readonly string[]) =>
    Array.from(
      store.rawEvents({ types }),
      (row): SignalEvent => JSON.parse(row.body),
    );
  const finished = (taskId: string): boolean => {
    const task = store.getTask(taskId);
    return task !== undefined && TERMINAL_STATUSES.includes(task.status);
  };
  // A grade that is shown nowhere starts no task and is in no request.
  const veil = new GradeVeil(store, scorersIn(effective.loaded));
  const trusts: GradesTrusted = ({ slug, ...made }) =>
    veil.hides(slug, made) === undefined;
  if (watch.grades !== undefined) {
    const { slug } = findScorer(effective, watch.grades);
    const signals = gradeSignals(
      read(["score.recorded"]),
      { slug, at: watch.at, trusts },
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
    trusts,
  }).filter(
    ({ kind }) => watch.problems === ANY_PROBLEM || kind === watch.problems,
  );
  return watchedItems({ watch, signals, finished, used, since });
}
