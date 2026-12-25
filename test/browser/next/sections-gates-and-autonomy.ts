/**
 * What the workbench must draw of the kit parts for checkpoints, a task's thread and autonomy.
 * `sections.ts` finds this file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "gate-lines",
    surfaces: PAPER,
    states: [
      "A gate a command kept closed",
      "A gate the worker kept closed",
      "A gate answered ahead",
      "A checkpoint that was passed",
      "Long text",
    ],
  },
  {
    id: "run-until",
    surfaces: PAPER,
    states: [
      "Chosen: no target",
      "Chosen: next",
      "Chosen: ready-for-review",
      "Chosen: pull-request",
      "A target this answer cannot name",
      "Off: only a person chooses",
      "Long text",
      "A gate that takes no target",
    ],
  },
  {
    id: "checkpoint",
    surfaces: PAPER,
    states: [
      "A task stopped at a checkpoint",
      "Long text",
      "Read only: every control off",
    ],
  },
  {
    id: "checkpoints-pane",
    surfaces: PAPER,
    states: [
      "A blueprint with checkpoints",
      "A gate that asks a person, and no lines of a file",
      "Long text",
    ],
  },
];
