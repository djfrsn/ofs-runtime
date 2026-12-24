/**
 * What the workbench must draw of the kit parts a task's guarantees are made of. `sections.ts`
 * finds this file, and says why these are written out.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "guarantees",
    surfaces: PAPER,
    states: [
      "all kept",
      "all kept, open",
      "one broke",
      "one not measured",
      "nothing was checked",
      "stacked",
      "long text",
      "long text, stacked",
      "many",
      "among the facts",
    ],
  },
  {
    id: "guarantee-scale",
    surfaces: PAPER,
    states: [
      "over its limit",
      "under its limit",
      "before is beside now",
      "no number before",
      "long numbers",
    ],
  },
];
