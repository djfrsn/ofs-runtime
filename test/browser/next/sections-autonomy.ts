/**
 * What the workbench must draw of the kit parts for an autonomy policy: what it said of a gate, a
 * gate it kept closed, its record and its settings. `sections.ts` finds this file, and says why
 * these are written out.
 */
import type { DrawnSection } from "./sections.js";

const PAPER = ["window", "card"];

export const SECTIONS: DrawnSection[] = [
  {
    id: "assessment",
    surfaces: PAPER,
    states: [
      "Would not have asked",
      "Would not have asked: why a person is still asked",
      "Would have asked: a rule over the diff",
      "Would have asked: a vote for a person",
      "Long text",
    ],
  },
  {
    id: "no-person",
    surfaces: PAPER,
    states: [
      "Kept closed: open",
      "Kept closed: folded",
      "The pull request, with auto-merge on",
      "The pull request, with auto-merge off",
    ],
  },
  {
    id: "policy-record",
    surfaces: PAPER,
    states: [
      "Shadow: 14 of 20 answers",
      "Enforce: the record is valid",
      "Over the limit, never replayed",
    ],
  },
  {
    id: "policy-settings",
    surfaces: PAPER,
    states: ["Shadow: enforce locked", "Enforce, with auto-merge"],
  },
];
