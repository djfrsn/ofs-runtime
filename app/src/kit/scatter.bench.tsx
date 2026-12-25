import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { UNBROKEN } from "./samples.ts";
import { Scatter, type ScatterPoint } from "./scatter.tsx";

const COST = {
  label: "Average cost per trial",
  write: (usd: number) => `USD ${usd.toFixed(2)}`,
};
const SCORE = {
  label: "Task correctness",
  write: (score: number) => score.toFixed(2),
};

/** Five, so that five of the colours are on the page. */
const FIVE: readonly ScatterPoint[] = [
  { label: "careful", x: 0.31, y: 0.87 },
  { label: "balanced", x: 0.2, y: 0.82 },
  { label: "fast", x: 0.12, y: 0.74 },
  { label: "thrifty", x: 0.05, y: 0.4 },
  { label: "default", x: 0.44, y: 1 },
];

const EIGHT = [
  ...FIVE,
  { label: "sixth", x: 0.1, y: 0.1 },
  { label: "seventh", x: 0.2, y: 0.2 },
  { label: "eighth", x: 0.3, y: 0.3 },
];

const drawn = (points: readonly ScatterPoint[]) => () => (
  <Scatter
    title="Task correctness against cost"
    named="Configuration"
    x={COST}
    y={SCORE}
    top={1}
    points={points}
  />
);

const without = (state: "loading" | "error" | "ready") => () => (
  <Scatter
    title="Task correctness against cost"
    named="Configuration"
    x={COST}
    y={SCORE}
    top={1}
    points={[]}
    empty="No configuration reported a cost"
    state={
      state === "error"
        ? { kind: "error", message: "The report could not be read." }
        : { kind: state }
    }
  />
);

const SCATTER_STATES: readonly BenchState[] = [
  { name: "Five", draw: drawn(FIVE) },
  { name: "One", draw: drawn(FIVE.slice(0, 1)) },
  {
    name: "At the ends of both axes",
    draw: drawn([
      { label: "nothing", x: 0, y: 0 },
      { label: "everything", x: 1, y: 1 },
    ]),
  },
  { name: "More than six", draw: drawn(EIGHT) },
  {
    name: "With their likely ranges",
    draw: drawn([
      { label: "careful", x: 0.31, y: 0.87, likely: { low: 0.73, high: 0.97 } },
      { label: "fast", x: 0.05, y: 0.4, likely: { low: 0.22, high: 0.6 } },
    ]),
  },
  { name: "Loading", draw: without("loading") },
  { name: "Empty", draw: without("ready") },
  { name: "Error", draw: without("error") },
  {
    name: "Long text",
    draw: drawn([
      { label: UNBROKEN, x: 0.2, y: 0.5 },
      { label: "fast", x: 0.1, y: 0.7 },
    ]),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "scatter",
    title: "Scatter",
    // After the chart, where it stood in the list.
    order: 391,
    states: SCATTER_STATES,
  },
];
