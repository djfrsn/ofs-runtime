/**
 * What the workbench must draw of the kit parts a visit of a task is made of: the stage opened in
 * place, the head of a visit, what it did, and its activity. `sections.ts` finds this file. The
 * states of the page itself are in the section `task`, with the page's other states.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "stage-open",
    surfaces: PAPER,
    states: [
      "agent work",
      "agent work, by a worker on the robot",
      "review",
      "review, nothing found",
      "delivery",
      "command",
      "answer",
      "without a page to open",
      "long text",
    ],
  },
  {
    id: "visit-head",
    surfaces: PAPER,
    states: ["head", "head, running", "head, long text", "stages"],
  },
  {
    id: "visit-card",
    surfaces: PAPER,
    states: [
      "checks, closed",
      "checks, open",
      "rows, closed",
      "rows, open",
      "facts and a way",
      "long text",
    ],
  },
  {
    id: "talk",
    surfaces: PAPER,
    states: [
      "closed",
      "open, short",
      "open, longer than its area, running",
      "a note in place of entries",
      "long text",
    ],
  },
  {
    id: "entry-row",
    surfaces: PAPER,
    states: [
      "closed",
      "hover",
      "focus",
      "open",
      "its JSON open",
      "nothing to open",
      "running",
      "failed",
      "not allowed",
      "rows inside",
      "long text",
    ],
  },
  {
    id: "thought",
    surfaces: PAPER,
    states: [
      "short",
      "long",
      "under way",
      "before the first words",
      "a summary",
      "hover",
      "focus",
      "its JSON open",
      "without a time",
      "long text",
    ],
  },
  {
    id: "last-thought",
    surfaces: PAPER,
    states: ["one line", "more than two lines", "hover", "focus", "long text"],
  },
  {
    id: "result",
    surfaces: PAPER,
    states: [
      "a change",
      "a file",
      "a long file",
      "a picture",
      "an output with an error",
      "matches",
      "records",
      "one record",
      "a text",
      "a to-do list",
      "nothing to show",
    ],
  },
  {
    id: "stage-summary",
    surfaces: PAPER,
    states: [
      "a change",
      "a verdict",
      "running",
      "a person's answer",
      "long text",
    ],
  },
  {
    id: "activity",
    surfaces: PAPER,
    live: true,
    states: [
      "activity",
      "narrowed to nothing",
      "live, with the middle hidden",
      "the middle being read",
      "the middle open, and new rows",
    ],
  },
];
