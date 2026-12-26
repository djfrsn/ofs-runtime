/** What the workbench must draw of the numbers with a line, in a bar and in a line of a card. */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "trend-number",
    surfaces: ["window", "card"],
    states: [
      "In a bar",
      "In a bar, hover",
      "In a bar, focus",
      "In a bar, loading",
      "In a bar, no number",
      "In a slim bar",
      "In a slim bar, loading",
      "In a slim bar, no number",
      "In a slim bar, long numbers",
      "In a line",
      "In a line, focus",
      "In a line, loading",
      "In a line, no number",
    ],
  },
];
