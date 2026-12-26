/**
 * What the workbench must draw of a record's states. `sections.ts` finds this file, and says why
 * these are written out.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "states",
    surfaces: PAPER,
    states: [
      "pill",
      "pill, hover",
      "pill, focus",
      "pill, each colour",
      "pill, open",
      "pill, open, long names",
      "lines, with a part that failed",
      "marks",
      "marks, before the first",
      "marks, long name",
      "why",
    ],
    late: { part: ".ofs-list-popover", count: 4 },
  },
  {
    id: "path-groups",
    surfaces: PAPER,
    states: ["each kind of row", "hover", "focus", "open, long names"],
  },
];
