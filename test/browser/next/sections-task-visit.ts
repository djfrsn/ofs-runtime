/**
 * What the workbench must draw of the kit parts a visit of a task is made of: the stage opened in
 * place, the head of a visit, what it did, and its activity. `sections.ts` finds this file. The
 * states of the page itself are in the section `task`, with the page's other states.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "stage-open",
    surfaces: PAPER,
    states: [
      "closed",
      "open",
      "open, the late line asked for",
      "open, the late line not kept",
      "long text",
    ],
  },
  {
    id: "visit-head",
    surfaces: PAPER,
    states: [
      "head",
      "head, running, little known",
      "head, long text",
      "stages",
    ],
  },
  {
    id: "visit-card",
    surfaces: PAPER,
    states: [
      "card",
      "card, a text shown",
      "text: asked for, not kept",
      "nothing in it",
      "long text",
    ],
  },
  {
    id: "activity",
    surfaces: PAPER,
    live: true,
    states: [
      "activity",
      "narrowed to nothing",
      "live, with the middle hidden",
      "the middle being read",
      "the middle open, and new rows",
    ],
  },
];
