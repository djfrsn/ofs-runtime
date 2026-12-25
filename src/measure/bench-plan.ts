import type { BenchPlan } from "../exec/events/benchmark.js";
import { MeasureError } from "./scorers.js";

/** How large a benchmark run has to be, for every way in that starts one. */

/** Fewer tasks or trials than these cannot tell a better configuration from chance. */
const LEAST_TASKS = 20;
export const LEAST_TRIALS = 3;

const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/**
 * Whether the run is a comparison or a try-out (one configuration, one trial for each task); a run
 * that is neither is refused with the least size and the reason.
 */
export function kindOfRun(
  size: Pick<BenchPlan, "configurations" | "tasks" | "trials">,
): BenchPlan["kind"] {
  const { configurations, tasks, trials } = size;
  if (!Number.isInteger(trials) || trials < 1)
    throw new MeasureError("trials must be a whole number >= 1");
  if (trials === 1 && configurations.length === 1) return "try-out";
  if (tasks.length >= LEAST_TASKS && trials >= LEAST_TRIALS)
    return "comparison";
  throw new MeasureError(
    `a benchmark run has at least ${LEAST_TASKS} tasks and ${LEAST_TRIALS} trials, and this one has ${counted(tasks.length, "task")} and ${counted(trials, "trial")}: fewer cannot tell a better configuration from chance. A try-out, which compares nothing, takes one configuration and one trial for each task`,
  );
}
