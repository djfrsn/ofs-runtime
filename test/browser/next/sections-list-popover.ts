/**
 * What the workbench must draw of the short list of links behind the button that counts them.
 * `sections.ts` finds this file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "list-popover",
    live: true,
    surfaces: ["sidebar"],
    states: [
      "closed",
      "open, one is where the reader is",
      "open, more than it shows at once",
      "open, not loaded yet",
      "open, not answered",
      "open, none",
    ],
    late: { part: ".ofs-list-popover", count: 5 },
  },
];
