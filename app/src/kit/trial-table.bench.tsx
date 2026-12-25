import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import {
  RunFigures,
  type TrialCell,
  type TrialLook,
  type TrialRow,
  TrialTable,
} from "./trial-table.tsx";

const FIGURES = [
  { label: "Finished", value: "7 of 24", under: "5 passed · 2 failed" },
  { label: "Running now", value: "2", under: "Side by side" },
  { label: "Estimate", value: "~1h 20m left", under: "Agent time" },
  { label: "Cost so far", value: "≥ $4.10", under: "Local estimate" },
];

const LOOKS: readonly (readonly [TrialLook, string])[] = [
  ["passed", "12m"],
  ["failed", "9m"],
  ["out-of-time", "1h 00m"],
  ["broke", "1m"],
  ["running", "4m"],
  ["waiting", "Waiting"],
];

const cells = (row: string, count: number): TrialCell[] =>
  Array.from({ length: count }, (_, at) => {
    const [look, text] = LOOKS[at % LOOKS.length] ?? ["waiting", "Waiting"];
    const says = `${text}: ${row}, trial ${at + 1}`;
    return { id: `${row} ${at}`, look, text, says, to: "/workbench" };
  });

const row = (title: string, configurations: number): TrialRow => ({
  id: title,
  title,
  cells: Array.from({ length: configurations }, (_, at) =>
    cells(`${title}, configuration ${at + 1}`, 6 / configurations),
  ),
});

const table = (narrow: boolean, title: string, names: readonly string[]) => (
  <TrialTable
    title="Trials"
    label={`${title}, trials`}
    configurations={names}
    trials={6 / names.length}
    rows={[row(title, names.length), row(`${title} again`, names.length)]}
    narrow={narrow}
    foot="11 more tasks · Waiting"
  />
);

const STATES: readonly BenchState[] = [
  {
    name: "A run that goes on",
    draw: () => (
      <RunFigures
        figures={FIGURES}
        bar={{ label: "Trials", done: 7, running: 2, total: 24 }}
      />
    ),
  },
  {
    name: "A run that is over, long text",
    draw: () => (
      <RunFigures
        figures={FIGURES.map((one) => ({ ...one, value: LONG, under: LONG }))}
        bar={{ label: "Trials", done: 7, running: 0, total: 24, over: true }}
      />
    ),
  },
  {
    name: "A cell for each trial",
    draw: () => table(false, "Export the order list", ["careful", "fast"]),
  },
  {
    name: "A block for each task",
    draw: () => table(true, "Export the order list", ["careful", "fast"]),
  },
  {
    name: "Trials, long names",
    draw: () => table(false, UNBROKEN, [UNBROKEN, `${UNBROKEN}-2`]),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "trial-table", title: "Trials of a run", states: STATES },
];
