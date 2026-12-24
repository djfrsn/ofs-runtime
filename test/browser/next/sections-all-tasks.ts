/**
 * What the workbench must draw of the tasks of every factory, which `sections.ts` finds: written out
 * here and not read from the app, so a state that is lost there is missed here.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  // `all-tasks.test.ts` has what is drawn there.
  {
    id: "all-tasks",
    surfaces: ["window"],
    states: [
      "Many factories",
      "One factory",
      "Nothing waiting",
      "A factory that cannot be read",
      "The tasks of one of them",
      "No task yet",
      "Long names",
      "Loading",
      "Unavailable",
    ],
  },
];
