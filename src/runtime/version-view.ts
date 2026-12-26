/**
 * A version that waits, as a person reads it: what each of its tasks is called and what to try of it,
 * and how far all of them are. The same for `ofs done` and for the page. Read only.
 */
import type { TaskLabels } from "../deliver/state.js";
import { criteriaInForce, CRITERIA_EVENTS } from "../exec/answerer.js";
import { factoryState } from "../exec/factory-digest.js";
import { taskStates } from "../exec/state-routes.js";
import type { Store } from "../exec/store.js";
import { TRACE_LOG_TYPES, traceOf } from "../exec/task-states.js";
import { oneLine, suggestedTry } from "../exec/try-line.js";
import { storedLabels } from "./records.js";
import type { WaitingVersion } from "./versions.js";

interface VersionTaskView extends TaskLabels {
  id: string;
  /** One line of what to open or do; absent when the task's record has nothing to go by. */
  try?: string;
}

export interface VersionView {
  version: string;
  commit: string;
  at: string;
  repository: string;
  /** The last state that every one of the tasks has reached; absent when there is none. */
  state?: string;
  tasks: VersionTaskView[];
}

/** The first criterion that is to be shown in a picture or a recording: a person can see that one. */
function seenCriterion(store: Store, taskId: string): string | undefined {
  const plan = store.eventsOf(taskId, ["proof.plan.recorded"]).at(-1);
  return plan?.payload.plan.criteria.find(
    ({ proof }) => proof?.type === "screenshot" || proof?.type === "video",
  )?.text;
}

/** What to try: what the worker that made the change said, else a criterion of the task. */
const whatToTry = (store: Store, taskId: string): string | undefined =>
  oneLine(
    suggestedTry(store, taskId) ??
      seenCriterion(store, taskId) ??
      criteriaInForce(store.eventsOf(taskId, CRITERIA_EVENTS)).criteria[0]
        ?.text,
  );

/** The states a task has reached, in the factory's order. */
function reachedBy(store: Store, taskId: string): string[] {
  const task = store.getTask(taskId);
  if (task === undefined) return [];
  const trace = traceOf(store.eventsOf(taskId, TRACE_LOG_TYPES));
  const states = taskStates(
    store,
    task.status,
    factoryState(store, taskId),
    trace,
  );
  return (states?.states ?? []).flatMap(({ name, reached }) =>
    reached ? name : [],
  );
}

export function versionView(
  store: Store,
  { version, commit, at, repository, tasks }: WaitingVersion,
): VersionView {
  const reached = tasks.map(({ id }) => reachedBy(store, id));
  const state = reached[0]?.findLast((name) =>
    reached.every((names) => names.includes(name)),
  );
  return {
    version,
    commit,
    at,
    repository,
    ...(state !== undefined && { state }),
    tasks: tasks.map(({ id }) => {
      const line = whatToTry(store, id);
      return {
        id,
        ...storedLabels(store, id),
        ...(line !== undefined && { try: line }),
      };
    }),
  };
}
