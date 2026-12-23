/**
 * What the workbench must draw of New task: its states, as links to a page of their own.
 * `sections.ts` finds this file; what a person types there is `new-task.test.ts`'s.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "new-task",
    surfaces: ["window"],
    states: [
      "Nothing written",
      "Several repositories",
      "No repository",
      "Long names",
      "Loading",
      "Unavailable",
    ],
  },
];
