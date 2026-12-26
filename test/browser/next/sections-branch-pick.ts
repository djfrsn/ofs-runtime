/**
 * What the workbench must draw of the button that names a branch, and of its menu.
 * `sections.ts` finds this file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "branch-pick",
    surfaces: ["window", "card"],
    states: [
      "the usual branch",
      "another branch",
      "lands in another",
      "the agent's choice",
      "no branch known",
      "no longer there",
      "long names",
      "open",
      "open, searched",
      "open, nothing found",
      "open, the agent's choice",
      "open, not loaded yet",
      "open, not answered",
      "open, no longer there",
      "open, no longer there to land in",
      "open, long names",
      "open, where it lands",
    ],
    late: { part: ".ofs-branch-menu", count: 20 },
  },
];
