/**
 * What the workbench must draw of the marks of agents and models. `sections.ts` finds this file.
 * Written out here and not read from the app, so a state that is lost there is missed.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "agent-mark",
    surfaces: ["window", "card"],
    states: [
      "Before the names of agents",
      "Before the names of models",
      "In a box, before the row of an agent",
      "Who did it, with the model's everyday name",
    ],
  },
];
