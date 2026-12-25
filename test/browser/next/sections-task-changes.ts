/**
 * What the workbench must draw of the parts a task's changes open in: the lines of a file, and the
 * drop-down of its commits. `sections.ts` finds this file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "file-change",
    live: true,
    surfaces: ["window", "card"],
    states: [
      "a short change",
      "a part of a long change",
      "the rest, hover",
      "the rest, focus",
      "the rest is loading",
      "a language that is not known",
      "a sentence, and what can be done",
      "it is being read",
      "long text",
    ],
  },
  {
    id: "commit-menu",
    surfaces: ["window", "card"],
    states: [
      "closed",
      "closed, hover",
      "closed, focus",
      "how many is not known yet",
      "rows: a local one, its details, one of no known size, one pushed",
      "long text",
    ],
  },
];
