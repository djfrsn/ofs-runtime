/**
 * The rounds of a task that was opened again (docs/execution.md, "Rounds"), each earlier one with
 * how far the task was in its states when the next began. Read from the log; writes nothing.
 */
import { factoryState } from "../../../exec/factory-digest.js";
import type { TaskRound } from "../../../exec/rounds.js";
import { taskStates } from "../../../exec/state-routes.js";
import type { TaskStates } from "../../../exec/states-types.js";
import type { Store } from "../../../exec/store.js";
import { TRACE_LOG_TYPES, traceOf } from "../../../exec/task-states.js";
import type { TaskRounds } from "./rounds-types.js";

/**
 * The states at the end of each round but the last, marks that came after its end among them. A
 * task that was moved to other files is read by the states it has now.
 */
function statesBefore(
  store: Store,
  taskId: string,
  rounds: readonly TaskRound[],
): readonly (TaskStates | undefined)[] {
  const factory = factoryState(store, taskId);
  if (factory.states === undefined) return [];
  const events = store.eventsOf(taskId, TRACE_LOG_TYPES);
  const ends = events.flatMap(({ type }, at) =>
    type === "task.reopened" ? [at] : [],
  );
  return ends.map((at, n) => {
    const end = rounds[n]?.end;
    return end === undefined
      ? undefined
      : taskStates(store, end, factory, traceOf(events.slice(0, at)));
  });
}

export function roundsDetail(
  store: Store,
  taskId: string,
  rounds: readonly TaskRound[] | undefined,
): TaskRounds {
  if (rounds === undefined) return {};
  const before = statesBefore(store, taskId, rounds);
  return {
    rounds: rounds.map(({ round, startedAt, reason, check, end }, at) => {
      const states = before[at];
      return {
        round,
        startedAt,
        ...(reason !== undefined && { reason }),
        ...(check !== undefined && { check }),
        ...(end !== undefined && { end }),
        ...(states !== undefined && { states }),
      };
    }),
  };
}
