/**
 * What the workbench must draw of the kit part a task's Evidence view says its proofs, its
 * decisions and the comparison of its log with. `sections.ts` finds this file; the states of the
 * page itself are in `sections-task.ts`.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "proofs",
    surfaces: ["window", "card"],
    states: [
      "proofs: runs, their output, a flag and a file",
      "proofs that did not pass",
      "decisions",
      "integrity: matches, differs, and no answer",
      "long text",
    ],
  },
];
