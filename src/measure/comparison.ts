/**
 * What a comparison asks of a benchmark run and of its tasks. The form that plans a run asks the
 * same (`app/src/pages/benchmarks`), so this module reads nothing and imports types alone.
 */
import type { TaskCheckName, TaskState } from "./task-state-types.js";

/** Fewer tasks or trials than these cannot tell a better configuration from chance. */
export const LEAST_TASKS = 20;
export const LEAST_TRIALS = 3;

const SHORT = {
  names: "names",
  exam: "exam",
  faults: "faults",
  request: "request",
  trial: "try-out",
} satisfies Record<TaskCheckName, string>;

/**
 * Why a comparison of these configurations leaves the task out; undefined when it takes it. A
 * configuration that is compared may not be the one that tried the task out.
 */
export function whyLeftOut(
  { checks, triedBy }: Pick<TaskState, "checks" | "triedBy">,
  compared: readonly string[],
): string | undefined {
  const missing = checks.find(({ state }) => state !== "passed");
  if (missing !== undefined) return `${SHORT[missing.check]}: ${missing.text}`;
  return triedBy.some((configuration) => !compared.includes(configuration))
    ? undefined
    : `${SHORT.trial}: only by ${triedBy.join(", ")}, which this run compares`;
}
