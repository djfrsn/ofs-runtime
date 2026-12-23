/**
 * What the workbench must draw for each page that is built: its states, as links to a page of their
 * own. Apart from `sections.ts`, which has the components, so that neither grows past what a file
 * may hold. A page adds its entry at the end.
 */
import type { DrawnSection } from "./sections.js";

export const PAGE_SECTIONS: DrawnSection[] = [
  // `dashboard.test.ts` has what is drawn there.
  {
    id: "dashboard",
    surfaces: ["window"],
    states: [
      "Nothing waiting",
      "One of each kind waiting",
      "Fifty waiting",
      "No factory",
      "One factory",
      "Six factories",
      "A factory that cannot run",
      "A factory whose files do not validate",
      "A factory that cannot be shown",
      "Runner not running",
      "Long names",
      "A server that does not say everything",
      "Loading",
      "Unavailable",
    ],
  },
];

/** What a person types there is `new-task.test.ts`'s. Its place is after Self-improvement. */
export const NEW_TASK_SECTION: DrawnSection = {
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
};
