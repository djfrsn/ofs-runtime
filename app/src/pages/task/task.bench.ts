/** The states of the page of a task, each at `/workbench/shell?state=task/<id>`. */
import type { PageBench } from "../bench.ts";
import { STATES } from "./seed.ts";
import { ACTING_STATES } from "./seed-acting.ts";
import { EARLY_STATES } from "./seed-early.ts";
import { COURSE_STATES } from "./seed-course.ts";
import { DOCUMENT_STATES } from "./seed-documents.ts";
import { EVIDENCE_STATES } from "./seed-evidence.ts";
import { VISIT_STATES } from "./seed-visit.ts";

export const BENCH: PageBench = new Map([
  ["waiting", { name: "Waiting at a gate", ...ACTING_STATES.waiting }],
  [
    "waiting-read-only",
    { name: "Waiting at a gate: read only", ...ACTING_STATES.readOnly },
  ],
  [
    "waiting-delegate",
    { name: "Waiting at a gate: as a delegate", ...ACTING_STATES.delegate },
  ],
  [
    "answering",
    {
      name: "An answer the server has not taken yet",
      ...ACTING_STATES.answering,
    },
  ],
  [
    "answer-refused",
    { name: "An answer the server refuses", ...ACTING_STATES.refused },
  ],
  [
    "answer-too-late",
    { name: "An answer that comes too late", ...ACTING_STATES.tooLate },
  ],
  [
    "answer-taken",
    { name: "An answer the server takes", ...ACTING_STATES.answers },
  ],
  [
    "answer-no-runner",
    { name: "An answer with no runner alive", ...ACTING_STATES.noRunner },
  ],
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
  ["long-names", { name: "Long names", ...STATES.longNames }],
  [
    "fields-absent",
    { name: "A server that does not say everything", ...STATES.fieldsAbsent },
  ],
  ["no-such-task", { name: "No such task", at: "tasks/t-none" }],
  ["loading", { name: "Loading", at: "tasks/t-wait1", server: "not yet" }],
  ["unavailable", { name: "Unavailable", at: "tasks/t-wait1", server: "no" }],
  ...EVIDENCE_STATES,
  ...DOCUMENT_STATES,
  ...COURSE_STATES,
  ...VISIT_STATES,
]);
