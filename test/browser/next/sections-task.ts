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
      "head, with an act",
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
      "criteria in the form: as they are",
      "criteria in the form: with changes",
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
    "Waiting at a gate: an answer may change the criteria",
    "An answer the server has not taken yet",
    "An answer the server refuses",
    "An answer that comes too late",
    "An answer the server takes",
    "An answer with no runner alive",
    "Running",
    "Running: a person may cancel",
    "Running on, after a gate",
    "Queued: the runner is offline",
    "Starting: no stage has begun",
    "Held: the factory changed",
    "Held: a person may continue or cancel",
    "Held: continued with no runner alive",
    "Held: a person cancels",
    "Held: a delegate may continue",
    "Held: a command the server has not taken yet",
    "Held: a command the server refuses",
    "Failed",
    "Failed: a person may retry",
    "Failed: a person marks it resolved",
    "Failed: as a delegate",
    "Failed: a retry that comes too late",
    "Failed: a retry after which it fails again",
    "Cancelled",
    "Failed, and marked resolved",
    "Completed",
    "Long names",
    "A server that does not say everything",
    "No such task",
    "Loading",
    "Unavailable",
  ],
};

export const SECTIONS: DrawnSection[] = [...RECORD_SECTIONS, TASK_SECTION];
