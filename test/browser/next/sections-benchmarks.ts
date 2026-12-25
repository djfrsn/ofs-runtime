/**
 * What the workbench must draw of the Benchmarks page and of the kit parts made for it and for the
 * Scorers page. `sections.ts` finds this file. Written out here and not read from the app, so a
 * state that is lost there is missed.
 */
import type { DrawnSection } from "./sections.js";

type Drawn = DrawnSection;

const PAPER = ["window", "card"];
const NO_DATA = ["Loading", "Empty", "Error"];

/** The kit parts, after the chart in the workbench. */
const KIT: Drawn[] = [
  {
    id: "scatter",
    live: true,
    surfaces: PAPER,
    states: [
      "Five",
      "One",
      "At the ends of both axes",
      "More than six",
      "With their likely ranges",
      ...NO_DATA,
      "Long text",
    ],
  },
  {
    id: "heatmap",
    live: true,
    surfaces: PAPER,
    states: [
      "Three by three",
      "Every step",
      "Words, a sign and a line under the head",
      ...NO_DATA,
      "Long text",
    ],
  },
  {
    id: "stat-words",
    live: true,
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
      "The head of one of several",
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
      "The card of a comparison",
      "The card of a comparison, too close to call",
      "The card of a comparison, long names",
      "A notice that warns",
      "A foot card",
      "The text of a file",
      "The text of a file, long",
    ],
  },
];

/** The parts of the form that plans a run. */
const PLAN: Drawn = {
  id: "run-plan",
  surfaces: PAPER,
  states: [
    "Rows to take or leave",
    "A count in the middle",
    "A count at its least",
    "A count at its most",
    "An estimate",
    "No estimate",
    "What starts it",
  ],
};

/** The trials of a run: its figures, and a cell for each. */
const TRIALS: Drawn = {
  id: "trial-table",
  surfaces: PAPER,
  states: [
    "A run that goes on",
    "A run that is over, long text",
    "A cell for each trial",
    "A block for each task",
    "Trials, long names",
  ],
};

/** `measure-pages.test.ts` has what is drawn of the page. */
const BENCHMARKS: Drawn = {
  id: "benchmarks",
  surfaces: ["window"],
  states: [
    "Runs",
    "Runs queued, going on and cancelled",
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
    "A run that is going on, not in the queue",
    "A run that waits",
    "A run that goes on",
    "A run that is put first",
    "A run that goes on, for a delegate",
    "A run that is being cancelled",
    "A run that was cancelled",
    "The trials of a run",
    "The trials of one configuration",
    "A trial that failed",
    "A trial that never started",
    "A trial that is running",
    "A trial with long names",
    "A run of another factory",
    "A run with a clear winner",
    "A run with no clear winner",
    "A run with a winner and no quality score",
    "A try-out",
    "A run with a cost not known for all trials",
    "A run with a verdict and long names",
    "A new run, with what earlier trials took",
    "A new run, with part of it never run",
    "A new run of a suite that never ran",
    "A new run of enough tasks",
    "A new run whose plan the runtime refuses",
    "A new run, for a delegate",
    "A new run, long names",
    "A new run of a suite the factory does not have",
    "An answer that cannot be read",
    "Loading",
    "Unavailable",
  ],
};

export const SECTIONS: DrawnSection[] = [...KIT, PLAN, TRIALS, BENCHMARKS];
