/**
 * What the workbench must draw of a message to a worker. `sections.ts` finds this file, and says
 * why these are written out.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "message",
    surfaces: ["window", "card"],
    states: [
      "delivered",
      "waiting to be delivered",
      "never delivered",
      "a long one, folded",
      "older: one line each",
      "long text",
    ],
  },
];
