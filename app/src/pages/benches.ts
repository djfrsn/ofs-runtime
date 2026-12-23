/**
 * The states of each page that is built, one line each, under the page's id. Apart from
 * `registry.ts`, so that the control room people use loads no made-up answer.
 */
export { DASHBOARD_BENCH as dashboard } from "./dashboard/dashboard.bench.ts";
export { METRICS_BENCH as metrics } from "./metrics/metrics.bench.ts";
export { NEW_TASK_BENCH as "new-task" } from "./new-task/new-task.bench.ts";
export { IMPROVEMENT_BENCH as improvement } from "./improvement/improvement.bench.ts";
export { BENCHMARKS_BENCH as benchmarks } from "./benchmarks/benchmarks.bench.ts";
export { SCORERS_BENCH as scorers } from "./scorers/scorers.bench.ts";
export { TASKS_BENCH as tasks } from "./tasks/tasks.bench.ts";
export { BLUEPRINT_BENCH as blueprint } from "./blueprint/blueprint.bench.ts";
