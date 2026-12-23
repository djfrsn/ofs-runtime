/**
 * What the workbench must draw of the Automations page and of the kit parts made for it.
 * `sections.ts` finds this file. Written out here and not read from the app, so a state that is
 * lost there is missed. `automations.test.ts` has what is drawn of the page.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "automation-card",
    surfaces: ["window"],
    states: [
      "A poll that runs",
      "One that nothing fires",
      "A failed poll, long words",
      "No end",
    ],
  },
  {
    id: "runner-line",
    surfaces: ["window", "card"],
    states: [
      "The runner runs",
      "No runner",
      "A switch that is off, on and off",
      "A text from outside",
    ],
  },
  {
    id: "automations",
    surfaces: ["window"],
    states: [
      "Five automations",
      "No runner",
      "No automation",
      "Files that cannot be read",
      "Long names",
      "One poll",
      "One poll, more polls kept than shown",
      "One poll that never polled",
      "One poll that keeps failing",
      "One that nothing fires",
      "One poll, no runner",
      "One poll, long names",
      "An automation the factory does not have",
      "The form of a new automation",
      "An answer that cannot be read",
      "Loading",
      "Unavailable",
    ],
  },
];
