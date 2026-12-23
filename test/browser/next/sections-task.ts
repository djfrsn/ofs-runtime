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
    surfaces: PAPER,
    states: ["gate", "gate, long text", "hold", "reply, switched off"],
  },
];

/** The page of one task, each state on a page of its own. */
const TASK_SECTION: DrawnSection = {
  id: "task",
  surfaces: ["window"],
  states: [
    "Waiting at a gate",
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
  ],
};

export const SECTIONS: DrawnSection[] = [...RECORD_SECTIONS, TASK_SECTION];
