/**
 * What the workbench must draw of the Self-improvement page and of the parts made for it, in a file
 * of its own so that the list of every section stays short: `sections.ts` puts them in their places.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

/** After `Disclosure`, as the workbench has them. */
const PARTS: DrawnSection[] = [
  {
    id: "record-list",
    surfaces: PAPER,
    states: [
      "Rest",
      "Hover",
      "Focus",
      "Pressed",
      "One open",
      "Empty",
      "Long text",
    ],
  },
  {
    id: "tab-chips",
    surfaces: PAPER,
    states: [
      ...["rest", "hover", "focus-visible", "pressed"].map(
        (how) => `chips, one selected, ${how}`,
      ),
      "chips, disabled",
      "chips, long text",
    ],
  },
  {
    id: "improvement-parts",
    surfaces: ["window"],
    states: [
      "Button, medium",
      "Button, medium, off",
      "Section, list with a larger head",
    ],
  },
];

/** `improvement.test.ts` has what is drawn there. */
const PAGE: DrawnSection = {
  id: "improvement",
  surfaces: ["window"],
  states: [
    "Proposals to review",
    "A proposal open",
    "A refused proposal open",
    "A dismissed proposal open",
    "A proposal whose record cannot be read",
    "A pattern open",
    "Nothing to review",
    "Nothing in the log yet",
    "Fifty proposals and many patterns",
    "A factory whose files cannot be read",
    "A factory whose state cannot be read",
    "Long names",
    "A server that does not say everything",
    "Loading",
    "Unavailable",
  ],
};

/** The sections with the parts after `disclosure` and the page last. */
export function withImprovement(sections: DrawnSection[]): DrawnSection[] {
  const at = sections.findIndex(({ id }) => id === "disclosure") + 1;
  return [...sections.slice(0, at), ...PARTS, ...sections.slice(at), PAGE];
}
