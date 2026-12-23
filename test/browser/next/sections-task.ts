/**
 * What the workbench must draw of a task's page and of the kit parts it is made of. `sections.ts`
 * finds this file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

/** `Record`, `StageList` and `GateCard` of the kit. */
const RECORD_SECTIONS: DrawnSection[] = [
  {
    id: "record",
    surfaces: PAPER,
    states: [
      "head",
      "head, long text",
      "request",
      "facts in tabs",
      "path",
      "notice: failed",
      "notice: quiet",
      "notice: settled",
      "before anything happened",
      "card over the columns",
    ],
  },
  {
    id: "stage-list",
    live: true,
    surfaces: PAPER,
    states: [
      "every row",
      "attempts, and what a person settled",
      "starting",
      "a row from a plugin",
      "completed",
      "long text",
    ],
  },
  {
    id: "gate-card",
    // The button of an answer that is being sent.
    live: true,
    surfaces: PAPER,
    states: [
      "gate",
      "gate, long text",
      "gate the page answers: rest",
      "gate the page answers: sending",
      "gate the page answers: refused",
      "gate the page answers: off",
      "hold",
      "reply, switched off",
    ],
  },
];

/** The page of one task, each state on a page of its own. */
const TASK_SECTION: DrawnSection = {
  id: "task",
  surfaces: ["window"],
  states: [
    "Waiting at a gate",
    "Waiting at a gate: read only",
    "Waiting at a gate: as a delegate",
    "An answer the server has not taken yet",
    "An answer the server refuses",
    "An answer that comes too late",
    "An answer the server takes",
    "An answer with no runner alive",
    "Running",
    "Running on, after a gate",
    "Queued: the runner is offline",
    "Starting: no stage has begun",
    "Held: the factory changed",
    "Failed",
    "Cancelled",
    "Failed, and marked resolved",
    "Completed",
    "Long names",
    "A server that does not say everything",
    "No such task",
    "Loading",
    "Unavailable",
    "Criteria: proposed, waiting at their gate",
    "Criteria: approved at their gate, in force",
    "Criteria: changed at a gate, and reviewed",
    "Criteria: given with the request, all met",
    "Evidence: the criteria of a reviewed task",
    "Evidence: criteria that wait at their gate",
    "Evidence: a task without criteria",
    "Evidence: no criteria could be proposed",
    "Evidence: long text",
    "Documents: a text document, and an HTML one beside it",
    "Documents: one chosen by the address",
    "Documents: none attached",
    "Documents: one that cannot be read",
    "Documents: long names",
    "Delivered: a pull request",
    "A delivery that failed",
    "A conflict, sent back and resolved",
    "Review round 2, with findings, and a review skipped",
    "Waiting to land: in the merge queue",
    "A command stage that ran once",
    "A landing that failed: the gate is open again",
    "Long text in what the stages did",
    "A stage opened in place",
    "A visit in depth",
    "A review visit in depth",
    "A visit that is running",
    "A visit with a long activity",
    "A visit's activity filtered to nothing",
    "The address of one event",
    "The address of an event of the runtime's own",
    "The address of an event of no visit",
    "An event that is not there",
    "All events of the task",
    "A visit on a server without the visit route",
    "A stage opened in place on a server without the visit route",
    "A visit with long names",
  ],
};

export const SECTIONS: DrawnSection[] = [...RECORD_SECTIONS, TASK_SECTION];
