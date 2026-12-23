/**
 * What the workbench must draw of stopping the runner: the question, in each of its wordings.
 * `sections.ts` finds this file; the buttons are on the Dashboard's states.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "runner-stop",
    surfaces: ["window"],
    states: [
      "asked, two tasks run",
      "asked, no task runs",
      "asked of the runner that serves this page",
      "asked while it stops after its running steps",
    ],
  },
];
