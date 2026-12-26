/** The states of the page of a task, each at `/workbench/shell?state=task/<id>`. */
import type { PageBench } from "../bench.ts";
import { STATES } from "./seed.ts";
import { ACTING_STATES } from "./seed-acting.ts";
import { BRANCH_STATES } from "./seed-branch.ts";
import { CLOSED_STATES } from "./seed-closed.ts";
import { COMMAND_STATES } from "./seed-commands.ts";
import { ENDED_STATES } from "./seed-ended.ts";
import { EARLY_STATES } from "./seed-early.ts";
import { COURSE_STATES } from "./seed-course.ts";
import { CHANGE_STATES } from "./seed-changes.ts";
import { MADE_STATES } from "./seed-made.ts";
import { DOCUMENT_STATES } from "./seed-documents.ts";
import { ELAPSED_STATES } from "./seed-elapsed.ts";
import { EVIDENCE_STATES } from "./seed-evidence.ts";
import { GUARANTEE_STATES } from "./seed-guarantees.ts";
import { MATCH_STATES } from "./seed-match.ts";
import { MESSAGE_STATES } from "./seed-messages.ts";
import { OPENED_STATES } from "./seed-opened.ts";
import { PAUSE_STATES } from "./seed-pause.ts";
import { PATH_STATES } from "./seed-path.ts";
import { PULL_STATES } from "./seed-pulls.ts";
import { QUESTION_STATES } from "./seed-question.ts";
import { STATES_STATES } from "./seed-states.ts";
import { STEP_IN_STATES } from "./seed-stepin.ts";
import { STOPPED_STATES } from "./seed-stopped.ts";
import { VISIT_STATES } from "./seed-visit.ts";
import { SENT_BACK_STATES } from "./seed-talks.ts";
import { TALK_STATES } from "./seed-visit-talk.ts";
import { KIND_STATES } from "./seed-visit-kinds.ts";
import { WINDOW_STATES } from "./seed-window.ts";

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
  ["waiting-two", { name: "Waiting at two gates", ...ACTING_STATES.twoGates }],
  [
    "waiting-looked-at",
    {
      name: "Waiting at a gate: a delegate is at it",
      ...ACTING_STATES.lookedAt,
    },
  ],
  [
    "waiting-decision",
    { name: "A worker needs a decision", ...ACTING_STATES.needsDecision },
  ],
  [
    "waiting-criteria",
    {
      name: "Waiting at a gate: an answer may change the criteria",
      ...ACTING_STATES.criteria,
    },
  ],
  [
    "answering",
    {
      name: "An answer the server has not taken yet",
      ...ACTING_STATES.answering,
    },
  ],
  [
    "answer-noted",
    {
      name: "An answer with a note, the newest entry",
      ...ACTING_STATES.noted,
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
  [
    "running-person",
    { name: "Running: a person may cancel", ...COMMAND_STATES.running },
  ],
  [
    "running-delegate-given",
    {
      name: "Running: a delegate may cancel and write",
      ...COMMAND_STATES.runningGiven,
    },
  ],
  [
    "rename",
    { name: "Running: a person renames it", ...COMMAND_STATES.renamed },
  ],
  [
    "rename-refused",
    {
      name: "Running: a name the server refuses",
      ...COMMAND_STATES.renameRefused,
    },
  ],
  ["resumed", { name: "Running on, after a gate", ...EARLY_STATES.resumed }],
  ["queued", { name: "Queued: the runner is offline", ...STATES.queued }],
  [
    "starting",
    { name: "Starting: no stage has begun", ...EARLY_STATES.starting },
  ],
  [
    "first-turn",
    { name: "Running: its first turn", ...EARLY_STATES.firstTurn },
  ],
  [
    "branch-chosen",
    {
      name: "Its branch: an agent chose one that was there",
      ...BRANCH_STATES.existing,
    },
  ],
  [
    "branch-made",
    { name: "Its branch: an agent made it", ...BRANCH_STATES.new },
  ],
  [
    "branch-apart",
    { name: "Its branch: it lands in another", ...BRANCH_STATES.apart },
  ],
  [
    "branch-pending",
    { name: "Its branch: not chosen yet", ...BRANCH_STATES.pending },
  ],
  [
    "branch-not-chosen",
    {
      name: "Its branch: an agent could not choose",
      ...BRANCH_STATES.notChosen,
    },
  ],
  [
    "branch-lands-only",
    {
      name: "Its branch: only where it lands is recorded",
      ...BRANCH_STATES.landsOnly,
    },
  ],
  [
    "branch-unknown",
    {
      name: "Its branch: an agent could not choose, and none is recorded",
      ...BRANCH_STATES.unknown,
    },
  ],
  ["paused", { name: "Paused: its runner stopped", ...EARLY_STATES.paused }],
  [
    "held",
    {
      name: "Held, and on older files than the factory has now",
      ...STATES.held,
    },
  ],
  ["pausable", { name: "Running: may be paused", ...PAUSE_STATES.running }],
  ["stoppable", { name: "Running: may be stopped", ...PAUSE_STATES.stopping }],
  [
    "stoppable-command",
    { name: "Running a command that a stop loses", ...PAUSE_STATES.command },
  ],
  [
    "pausing",
    { name: "Pausing: its turn ends first", ...PAUSE_STATES.pausing },
  ],
  ["paused-by-hand", { name: "Paused by a person", ...PAUSE_STATES.paused }],
  [
    "paused-by-hand-delegate",
    { name: "Paused: a delegate may not resume it", ...PAUSE_STATES.noRule },
  ],
  [
    "held-person",
    { name: "Held: a person may continue or cancel", ...COMMAND_STATES.held },
  ],
  [
    "held-no-runner",
    {
      name: "Held: continued with no runner alive",
      ...COMMAND_STATES.heldNoRunner,
    },
  ],
  [
    "held-cancel",
    { name: "Held: a person cancels", ...COMMAND_STATES.heldCancel },
  ],
  [
    "held-delegate",
    { name: "Held: a delegate may continue", ...COMMAND_STATES.heldDelegate },
  ],
  [
    "held-sending",
    {
      name: "Held: a command the server has not taken yet",
      ...COMMAND_STATES.heldSending,
    },
  ],
  [
    "held-refused",
    {
      name: "Held: a command the server refuses",
      ...COMMAND_STATES.heldRefused,
    },
  ],
  ["failed", { name: "Failed", ...STATES.failed }],
  [
    "failed-person",
    { name: "Failed: a person may retry", ...COMMAND_STATES.failed },
  ],
  [
    "failed-resolve",
    {
      name: "Failed: a person marks it resolved",
      ...COMMAND_STATES.failedResolve,
    },
  ],
  [
    "failed-delegate",
    { name: "Failed: as a delegate", ...COMMAND_STATES.failedDelegate },
  ],
  [
    "failed-delegate-given",
    {
      name: "Failed: a delegate may retry and resolve",
      ...COMMAND_STATES.failedGiven,
    },
  ],
  [
    "failed-too-late",
    {
      name: "Failed: a retry that comes too late",
      ...COMMAND_STATES.failedTooLate,
    },
  ],
  [
    "failed-again",
    {
      name: "Failed: a retry after which it fails again",
      ...COMMAND_STATES.failedAgain,
    },
  ],
  ["cancelled", { name: "Cancelled", ...STATES.cancelled }],
  [
    "cancelled-person",
    { name: "Cancelled: a person may retry", ...COMMAND_STATES.cancelled },
  ],
  [
    "cancelled-delegate",
    {
      name: "Cancelled: as a delegate",
      ...COMMAND_STATES.cancelledDelegate,
    },
  ],
  [
    "cancelled-delegate-given",
    {
      name: "Cancelled: a delegate may retry",
      ...COMMAND_STATES.cancelledGiven,
    },
  ],
  ["resolved", { name: "Failed, and marked resolved", ...STATES.resolved }],
  ["complete", { name: "Completed", ...STATES.complete }],
  [
    "unchanged",
    { name: "Completed with nothing to change", ...STATES.unchanged },
  ],
  [
    "gates-not-opened",
    {
      name: "Completed past gates that did not open",
      ...CLOSED_STATES.pastGates,
    },
  ],
  ["long-names", { name: "Long names", ...STATES.longNames }],
  [
    "fields-absent",
    { name: "A server that does not say everything", ...STATES.fieldsAbsent },
  ],
  ["no-such-task", { name: "No such task", at: "tasks/t-none" }],
  ["loading", { name: "Loading", at: "tasks/t-wait1", server: "not yet" }],
  [
    "named-loading",
    {
      name: "Loading: its name is known from a list",
      at: "tasks/t-recent1",
      awaited: ["/api/task/t-recent1"],
    },
  ],
  ["unavailable", { name: "Unavailable", at: "tasks/t-wait1", server: "no" }],
  ...MESSAGE_STATES,
  ...EVIDENCE_STATES,
  ...DOCUMENT_STATES,
  ...CHANGE_STATES,
  ...MADE_STATES,
  ...COURSE_STATES,
  ...OPENED_STATES,
  ...PATH_STATES,
  ...STATES_STATES,
  ...PULL_STATES,
  ...GUARANTEE_STATES,
  ...VISIT_STATES,
  ...TALK_STATES,
  ...SENT_BACK_STATES,
  ...KIND_STATES,
  ...STEP_IN_STATES,
  ...MATCH_STATES,
  ...STOPPED_STATES,
  ...WINDOW_STATES,
  ...QUESTION_STATES,
  ...ELAPSED_STATES,
  ...ENDED_STATES,
]);
