/**
 * What the workbench must draw of a task's page and of the kit parts it is made of
 * (`sections.ts` has the rest, and says why these are written out).
 */
const PAPER = ["window", "card"];

/** The states of `Command` after those of a touch; `quiet` is the look under a form that is not sent. */
import { TASKS_SECTIONS } from "./sections-tasks.js";

export const COMMAND_OTHER = [
  "copied",
  "not copied",
  "quiet",
  "quiet, long text",
  "long text",
];

/** `Record`, `StageList` and `GateCard` of the kit. */
export const RECORD_SECTIONS = [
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
const TASK_SECTION = {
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

/** The sections after the Self-improvement page's: the page of one task, then the list's own. */
export const AFTER = [TASK_SECTION, ...TASKS_SECTIONS];
