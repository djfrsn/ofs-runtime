import type { BenchPlan } from "../exec/events/benchmark.js";
import { MeasureError } from "./scorers.js";
import type { TaskToCheck } from "./task-check.js";
import type { Store } from "../exec/store.js";
import { leftOutLines } from "./left-out.js";
import { taskStates, whyLeftOut } from "./task-state.js";

/** How large a benchmark run has to be, and which tasks it takes, for every way in that starts one. */

/** Fewer tasks or trials than these cannot tell a better configuration from chance. */
export const LEAST_TASKS = 20;
export const LEAST_TRIALS = 3;

const counted = (count: number, one: string): string =>
  `${count} ${one}${count === 1 ? "" : "s"}`;

/**
 * Whether the run is a comparison or a try-out (one configuration, one trial for each task); a run
 * that is neither is refused with the least size and the reason.
 */
function kindOfRun(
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

/**
 * The tasks of a run. A try-out takes them all: it is one of the checks. A comparison takes the ones
 * that passed every check at the version the run reads, and leaves the others out by name; it is
 * refused when too few remain. `compared` are the configurations it compares.
 */
export function tasksOfRun(
  store: Store,
  size: Pick<BenchPlan, "configurations" | "tasks" | "trials">,
  { versions, compared }: { versions: TaskToCheck[]; compared: string[] },
): Pick<BenchPlan, "tasks" | "kind" | "leftOut"> {
  const kind = kindOfRun(size);
  if (kind === "try-out") return { tasks: size.tasks, kind };
  const leftOut = taskStates(store, versions).flatMap((state) => {
    const reason = whyLeftOut(state, compared);
    return reason === undefined ? [] : [{ task: state.task, reason }];
  });
  if (leftOut.length === 0) return { tasks: size.tasks, kind };
  const out = new Set(leftOut.map(({ task }) => task));
  const tasks = size.tasks.filter((task) => !out.has(task));
  if (tasks.length < LEAST_TASKS)
    throw new MeasureError(
      `a comparison takes only tasks that passed every check, at least ${LEAST_TASKS}, and ${tasks.length} of these ${size.tasks.length} did. Left out:\n${leftOutLines(
        leftOut,
      )
        .map((line) => `  ${line}`)
        .join(
          "\n",
        )}\nofs bench check makes the checks, and a try-out of the suite is the last of them`,
    );
  return { tasks, kind, leftOut };
}
