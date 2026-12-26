/**
 * What the workbench must draw of the kit's Elapsed time. `sections.ts` finds this file, and says why
 * it is written out.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "elapsed",
    surfaces: ["window", "card"],
    states: [
      "section, closed",
      "section, open",
      "section, one kind chosen",
      "a stage that is open, and its attempts",
      "waterfall, one kind",
      "waterfall, all kinds",
    ],
  },
];
