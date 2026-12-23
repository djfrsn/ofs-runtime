/**
 * What the workbench must draw of the Inbox: its states, as links to a page of their own, and the
 * part it brought to the kit. `sections.ts` finds this file; `inbox.test.ts` has what is drawn there.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "inbox",
    surfaces: ["window"],
    states: [
      "Gates that wait",
      "Nothing waiting",
      "The answered gates",
      "No gate answered in the range",
      "No gate answered yet",
      "Filters that leave nothing",
      "Filters that leave nothing waiting",
      "Long text",
      "Long text, waiting",
      "A server that does not say everything",
      "Loading",
      "Unavailable",
    ],
  },
  {
    id: "answer-list",
    surfaces: ["window"],
    states: ["Rest", "Hover", "Focus", "Long text"],
  },
  {
    id: "open-gates",
    surfaces: ["window"],
    states: ["Rest", "Hover", "Focus", "Pressed", "Empty", "Long text"],
  },
];
