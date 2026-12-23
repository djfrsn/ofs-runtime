import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { LONG } from "./samples.ts";
import { type StateCount, StateCounts } from "./state-counts.tsx";

const EVERY: readonly StateCount[] = [
  { state: "warn", label: "Waiting on you", count: 2 },
  { state: "run", label: "Running", count: 3 },
  { state: "none", label: "Queued", count: 4 },
  { state: "blocked", label: "Blocked", count: undefined, notBuilt: true },
  { state: "held", label: "Held", count: 1 },
  { state: "fail", label: "Failed", count: 1 },
  { state: "ok", label: "Completed · 7 days", count: 1204 },
  { state: "merge", label: "Merged", count: 7 },
];

const countsOf = (counts: readonly StateCount[]) => () => (
  <StateCounts counts={counts} />
);

const STATE_COUNTS_STATES: readonly BenchState[] = [
  { name: "Every state", draw: countsOf(EVERY) },
  {
    name: "In two columns",
    draw: () => <StateCounts counts={EVERY} columns />,
  },
  {
    name: "All zero",
    draw: countsOf(EVERY.map((one) => ({ ...one, count: 0 }))),
  },
  {
    name: "Not available",
    draw: countsOf(EVERY.map((one) => ({ ...one, count: undefined }))),
  },
  {
    name: "Long text",
    draw: countsOf([
      { state: "warn", label: LONG, count: 2 },
      { state: "ok", label: "Done", count: 3 },
    ]),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "state-counts",
    title: "StateCounts",
    order: 310,
    states: STATE_COUNTS_STATES,
  },
];
