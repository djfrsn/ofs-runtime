/**
 * What the workbench must draw of the kit parts a task's page says a delivery, a review and a
 * command with. `sections.ts` finds this file; the states of the page itself are in
 * `sections-task.ts`.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "stage-body",
    surfaces: PAPER,
    states: [
      "a delivery",
      "a conflict that was sent back",
      "a command, and one that waits",
      "a stage that was opened",
      "long text",
    ],
  },
  {
    id: "pull-card",
    surfaces: PAPER,
    states: [
      "opened",
      "a draft in a stack, with a title",
      "merged",
      "long text",
    ],
  },
  {
    id: "pull-checks",
    surfaces: PAPER,
    live: true,
    states: [
      "a check in each state, and the description",
      "old, of another commit, and with some folded",
      "closed: all passed, one failed, several failed",
      "not read yet",
      "long text",
    ],
  },
  {
    id: "wait-card",
    surfaces: PAPER,
    live: true,
    states: [
      "waiting, with a note",
      "waiting, with no limit and no run yet",
      "long text",
    ],
  },
  {
    id: "review-round",
    surfaces: PAPER,
    states: [
      "changes requested, closed",
      "changes requested",
      "approved, skipped, and what the reviewer sees",
      "long text",
    ],
  },
  {
    id: "line-fold",
    surfaces: PAPER,
    states: [
      "Closed",
      "Hover",
      "Focus",
      "Open",
      "Open, and long",
      "Not known yet",
      "Long text",
    ],
  },
  {
    id: "risk-mark",
    surfaces: PAPER,
    late: { part: ".kit-tooltip", count: 8 },
    states: [
      "Each level",
      "Focus",
      "Its words, low",
      "Its words, medium",
      "Its words, high",
      "Its words, long text",
    ],
  },
];
