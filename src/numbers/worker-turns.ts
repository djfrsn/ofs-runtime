/**
 * What each worker did itself: the tasks it took a turn in, those turns, and the cost and the time
 * of those turns alone. It is not the split by worker of `report.ts`, which puts a whole task, with
 * all it cost, under the worker of its last stage turn. A pure function of what `spend.ts` folded.
 */
import { agentTimeOf, type AgentTime } from "../model/agent-time.js";
import type { CostSum } from "./cost.js";
import type { TimeRange } from "./range.js";
import { costOfTurns, divided, groupedBy, turnsIn } from "./spend-report.js";
import type { TaskSpend } from "./spend.js";

/** One worker's own turns in a range. */
export interface WorkerTurns {
  worker: string;
  /** The tasks it took at least one of the turns in, finished or not, sorted. */
  tasks: string[];
  turns: number;
  /** What the turns reported; the estimates and the turns that reported none are beside it. */
  cost: CostSum;
  /** `cost.usd` divided by the number of `tasks`; null when no turn reported a cost. */
  each: number | null;
  /** The same of `cost.estimatedUsd`: never part of `each`. */
  estimatedEach: number | null;
  agentTime: AgentTime;
}

export const WORKER_TURNS_DEFINITIONS = {
  workerTurns:
    "What each worker did itself: the tasks in which a turn of the worker returned in the range, whether or not the task has finished, with the number of those turns and their time (durationMs, tool calls included). A task several workers took turns in counts for each of them. The turns of stages, edges and gates count; a judge’s turn is a scorer’s and does not. It is not the split by worker, which puts a whole task under the worker of its last stage turn.",
  workerTurnsCost:
    "What the worker’s own turns in the range reported (usage.costUsd), and that sum divided by the tasks it took them in. A turn whose adapter reported no cost is never counted as zero, so the cost is a lower bound where there is one; a cost the runtime estimated is kept beside the sum and never added to it. A turn that was recorded with the whole total of its session counts with its own share.",
} as const satisfies Record<string, string>;

/** Each worker with a turn in the range, most tasks first. A turn that names no worker is in none. */
export function workerTurns(
  tasks: Iterable<TaskSpend>,
  range: TimeRange,
): WorkerTurns[] {
  const spent = [...tasks].map((spend) => ({ spend }));
  const own = turnsIn(spent, range).flatMap(({ turn, taskId }) =>
    turn.kind === "judge" || turn.worker === undefined || turn.worker === ""
      ? []
      : [{ turn, taskId, worker: turn.worker }],
  );
  return [...groupedBy(own, ({ worker }) => worker)]
    .map(([worker, of]): WorkerTurns => {
      const turns = of.map(({ turn }) => turn);
      const worked = [...new Set(of.map(({ taskId }) => taskId))].toSorted();
      const cost = costOfTurns(turns);
      return {
        worker,
        tasks: worked,
        turns: turns.length,
        cost,
        each: divided(cost.usd, worked.length),
        estimatedEach: divided(cost.estimatedUsd, worked.length),
        agentTime: agentTimeOf(turns),
      };
    })
    .toSorted(
      (a, b) =>
        b.tasks.length - a.tasks.length || a.worker.localeCompare(b.worker),
    );
}
