/**
 * What the workbench must draw of the kit parts of a task's evidence. `sections.ts` finds this
 * file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "criteria",
    surfaces: ["window", "card"],
    states: [
      "card: reviewed",
      "card: proposed",
      "card: all proven",
      "card: none",
      "card: long text",
      "line that opens",
      "line, opened",
    ],
  },
];
