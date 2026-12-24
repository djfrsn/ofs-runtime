/**
 * What the workbench must draw of the parts a task that looks finished is asked about with.
 * `sections.ts` finds this file; `looks-finished.test.ts` has what is drawn there.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "match",
    surfaces: PAPER,
    states: [
      "asked",
      "one of six",
      "long text",
      "what became of it",
      "more of them",
    ],
  },
  { id: "match-alone", surfaces: PAPER, states: ["yes", "no", "asked"] },
  {
    id: "match-lines",
    surfaces: PAPER,
    states: ["two lists", "nothing", "narrow", "long text"],
  },
  {
    id: "match-rows",
    surfaces: PAPER,
    states: ["one", "several", "one, narrow", "several, narrow", "long text"],
  },
];
