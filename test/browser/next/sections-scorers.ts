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
      "The label walk",
      "The label walk, a judge that agrees",
      "The label walk, a label not answered yet",
      "The label walk, a label the server refuses",
      "The label walk on a control room that only reads",
      "The label walk, every sample labelled",
      "The label walk, fewer verdicts than it needs",
      "The label walk, no verdict",
      "The label walk, long text",
      "The label walk of no scorer",
      "A new scorer, nothing typed",
      "A new scorer, filled in",
      "A new scorer the factory does not validate with",
      "A new scorer whose file is there",
      "A new scorer in a repository without a remote",
      "A new scorer the server refuses",
      "A new scorer, not answered yet",
      "A new scorer on a control room that only reads",
      "A new scorer on a control room that acts as a delegate",
      "A new scorer of a factory whose files do not load",
      "A new scorer, long text",
      "An answer that cannot be read",
      "Loading",
      "Unavailable",
    ],
  },
  {
    id: "label-walk",
    surfaces: ["window", "card"],
    once: "A sample and its question",
    states: [
      "A sample and its question",
      "Answered, and the judge agrees",
      "Labels with what they mean",
      "Long text",
      "How far: begun",
      "How far: nothing yet",
      "How far: all",
    ],
  },
];
