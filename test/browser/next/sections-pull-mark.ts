/** What the workbench must draw of a pull request where a page names one. */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "pull-mark",
    surfaces: ["window", "card"],
    live: true,
    states: [
      "Every state",
      "Hover",
      "Focus",
      "Pressed",
      "Checks: waiting, running, one failed, all passed",
      "Two checks and thirteen",
      "Long text",
    ],
  },
  {
    id: "pull-mark-cards",
    surfaces: ["window"],
    live: true,
    late: { part: ".ofs-pull-pop", count: 8 },
    states: [
      "Its card",
      "Its card, merged",
      "Its card, title and size not known",
      "Its card, long text",
      "Its checks",
      "Its checks, not all read",
      "Its checks, none read",
      "Its checks, thirteen",
    ],
  },
];
