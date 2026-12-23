/**
 * What the workbench must draw of the Benchmarks and the Scorers pages and of the kit parts made
 * for them, written out as `sections.ts` writes the others. In a file of its own because that one
 * is as long as a file may be; `withMeasure` puts each where the workbench has it.
 */
interface Drawn {
  id: string;
  surfaces: string[];
  states: string[];
}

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
      "More than five",
      "With its table",
      "Focus",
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

/** The sections with these among them: the kit parts after the chart, the pages at the end. */
export function withMeasure<Section extends { id: string }>(
  sections: (Section | Drawn)[],
): (Section | Drawn)[] {
  const chart = sections.findIndex(({ id }) => id === "chart") + 1;
  return [
    ...sections.slice(0, chart),
    ...KIT,
    ...sections.slice(chart),
    ...PAGES,
  ];
}
