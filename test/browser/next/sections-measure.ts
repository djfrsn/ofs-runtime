/**
 * What the workbench must draw of the Benchmarks and the Scorers pages and of the kit parts made
 * for them, written out as `sections.ts` writes the others. In a file of its own because that one
 * is as long as a file may be; `withMeasure` puts each where the workbench has it.
 */
import { withImprovement } from "./sections-improvement.js";
import type { DrawnSection } from "./sections.js";

type Drawn = DrawnSection;

const PAPER = ["window", "card"];
const NO_DATA = ["Loading", "Empty", "Error"];

/** After the chart, as the workbench lists them. */
const KIT: Drawn[] = [
  {
    id: "scatter",
    surfaces: PAPER,
    states: [
      "Five",
      "One",
      "At the ends of both axes",
      "More than six",
      ...NO_DATA,
      "Long text",
    ],
  },
  {
    id: "heatmap",
    surfaces: PAPER,
    states: ["Three by three", "Every step", ...NO_DATA, "Long text"],
  },
  {
    id: "stat-words",
    surfaces: PAPER,
    states: [
      "A note under the value",
      "A name as the value",
      "A long name",
      "A note and nothing recorded",
      "Not built yet",
      "A note while loading",
    ],
  },
  {
    id: "measure-parts",
    surfaces: PAPER,
    states: [
      "The head of a thing",
      "The head of a thing, long name",
      "Numbers",
      "A card that is a link",
      "A card that is a link, focus",
      "A card with no value, long name",
      "Filters and choices",
      "A trend of one",
      "A trend of several",
      "Rows that open",
      "Rows, long name",
      "The card of a run",
      "The card of a run, nothing recommended",
      "Panels, a notice and lines",
      "A foot card",
      "The text of a file",
      "The text of a file, long",
    ],
  },
];

/** After the pages before them, in the order of the registry: `measure-pages.test.ts` has what is drawn there. */
const PAGES: Drawn[] = [
  {
    id: "benchmarks",
    surfaces: ["window"],
    states: [
      "Runs",
      "The second suite, never run",
      "No run",
      "No run and no suite",
      "Sixty runs",
      "Long names",
      "A server that does not say everything",
      "The result of a run",
      "A result with a cost not reported and a configuration that did not run",
      "A result of seven configurations",
      "A result with long names",
      "A run whose report cannot be read",
      "A run of another factory",
      "An answer that cannot be read",
      "Loading",
      "Unavailable",
    ],
  },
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

/**
 * The sections with these among them: the kit parts after the chart, and the pages where the
 * workbench has them, which lists pages by their id.
 */
function withMeasure(sections: DrawnSection[]): DrawnSection[] {
  const all = [...sections];
  all.splice(all.findIndex(({ id }) => id === "chart") + 1, 0, ...KIT);
  for (const page of PAGES) {
    const after = all.findIndex(({ id }) => PAGE_IDS.has(id) && id > page.id);
    all.splice(after === -1 ? all.length : after, 0, page);
  }
  return all;
}

/** The pages of the workbench, which stand after every part of the kit. */
const PAGE_IDS = new Set(["dashboard", "improvement", "new-task"]);

/**
 * The sections with those of every page that has a file of its own. `sections.ts` is as long as a
 * file may be, so the pages are put together here and it calls this once.
 */
export const withPages = (sections: DrawnSection[]): DrawnSection[] =>
  withMeasure(withImprovement(sections));
