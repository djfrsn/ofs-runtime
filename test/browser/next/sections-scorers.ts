/**
 * What the workbench must draw of the Scorers page. `sections.ts` finds this file; the kit parts
 * the page shares with Benchmarks are in `sections-benchmarks.ts`. `measure-pages.test.ts` has what
 * is drawn of the page.
 */
import type { DrawnSection } from "./sections.js";

export const SECTIONS: DrawnSection[] = [
  {
    id: "scorers",
    surfaces: ["window"],
    states: [
      "Three scorers",
      "No scorer",
      "A scorer that never scored",
      "Eight scorers",
      "Long names",
      "A server that does not say everything",
      "One scorer, validated",
      "One scorer, not validated",
      "One scorer without a record",
      "One scorer that never scored",
      "One scorer, long names",
      "One scorer of a server that does not say everything",
      "A scorer the factory does not have",
      "An answer that cannot be read",
      "Loading",
      "Unavailable",
    ],
  },
];
