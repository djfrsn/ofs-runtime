/**
 * What the workbench must draw of what plugins add to the pages, and of the card of a plugin in a
 * factory's settings. `sections.ts` finds this file. Written out here and not read from the app, so
 * a state that is lost there is missed.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "contributions",
    surfaces: ["window"],
    states: [
      "A view, drawn",
      "A view whose plugin is behind",
      "A view whose plugin does not answer",
      "A view that could not be drawn",
      "Every view of a factory, by id",
      "A page of a plugin, under the frame's title",
      "The lines in a row, cut where it ends",
      "The line of each view",
      "Observed by plugins, older ones left out",
    ],
  },
  {
    id: "plugin-card",
    surfaces: ["window", "card"],
    states: ["Up to date", "Every state of delivery", "Long text"],
  },
];
