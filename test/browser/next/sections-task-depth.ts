/**
 * What the workbench must draw of the kit parts of a task's evidence. `sections.ts` finds this
 * file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "criteria",
    surfaces: ["window", "card"],
    states: [
      "card: reviewed",
      "card: all met",
      "card: all met, hover",
      "card: all met, focus",
      "card: not reviewed",
      "card: proposed",
      "card: none",
      "card: long text",
      "line that opens",
      "line, opened",
    ],
  },
  {
    id: "artifacts",
    surfaces: ["window", "card"],
    live: true,
    states: [
      "a pull request and documents, one of them open",
      "the ways to what it changed, one of them open, one not counted",
      "the pages the runtime writes, and the pictures: one open, some switched off",
      "nothing yet",
      "long text",
    ],
  },
  {
    id: "commits",
    surfaces: ["window", "card"],
    states: [
      "files, closed",
      "files, with their lines, one of them open",
      "files, hover",
      "files, focus",
      "files, without lines",
      "nothing in it",
      "long text",
    ],
  },
  {
    id: "documents",
    surfaces: ["window", "card"],
    states: [
      "a text document",
      "framed, and what is said in place of it",
      "at the width of a phone",
      "at the width of a tablet",
      "filling the page, drawn smaller, with the strip beside it",
      "as it is written",
      "none of that name",
      "long text",
    ],
  },
];
