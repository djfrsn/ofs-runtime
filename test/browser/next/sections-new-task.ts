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
      "A server that starts the task",
      "A server that queues it with no runner alive",
      "A server that has not answered the start yet",
      "A server that refuses the start",
      "The branches are not read yet",
      "The branches cannot be read",
      "The remote did not say its branches",
      "A branch was deleted since",
      "The repositories are not known yet",
      "A server started read-only",
      "Loading",
      "Unavailable",
    ],
  },
];
