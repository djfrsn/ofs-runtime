/** The states of the page of a task, each at `/workbench/shell?state=task/<id>`. */
import type { PageBench } from "../bench.ts";
import { STATES } from "./seed.ts";
import { EARLY_STATES } from "./seed-early.ts";

export const TASK_BENCH: PageBench = new Map([
  ["waiting", { name: "Waiting at a gate", ...STATES.waiting }],
  ["running", { name: "Running", ...STATES.running }],
  ["resumed", { name: "Running on, after a gate", ...EARLY_STATES.resumed }],
  ["queued", { name: "Queued: the runner is offline", ...STATES.queued }],
  [
    "starting",
    { name: "Starting: no stage has begun", ...EARLY_STATES.starting },
  ],
  ["held", { name: "Held: the factory changed", ...STATES.held }],
  ["failed", { name: "Failed", ...STATES.failed }],
  ["cancelled", { name: "Cancelled", ...STATES.cancelled }],
  ["resolved", { name: "Failed, and marked resolved", ...STATES.resolved }],
  ["complete", { name: "Completed", ...STATES.complete }],
  ["criteria", { name: "With acceptance criteria", ...EARLY_STATES.criteria }],
  ["long-names", { name: "Long names", ...STATES.longNames }],
  [
    "fields-absent",
    { name: "A server that does not say everything", ...STATES.fieldsAbsent },
  ],
  ["no-such-task", { name: "No such task", at: "tasks/t-none" }],
  ["loading", { name: "Loading", at: "tasks/t-wait1", server: "not yet" }],
  ["unavailable", { name: "Unavailable", at: "tasks/t-wait1", server: "no" }],
]);
