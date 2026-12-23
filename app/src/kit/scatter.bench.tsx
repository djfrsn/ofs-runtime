import type { BenchState } from "../workbench/bench.tsx";
import { UNBROKEN } from "./samples.ts";
import { Scatter, type ScatterPoint } from "./scatter.tsx";

const COST = { label: "Cost", unit: "USD" };
const RATE = { label: "Pass rate", unit: "%", most: 100 };

/** Five, so that every colour and every shape is on the page. */
const FIVE: readonly ScatterPoint[] = [
  { label: "careful", x: 0.31, y: 87 },
  { label: "balanced", x: 0.2, y: 82 },
  { label: "fast", x: 0.12, y: 74 },
  { label: "thrifty", x: 0.05, y: 40 },
  { label: "default", x: 0.44, y: 100 },
];

const SEVEN = [
  ...FIVE,
  { label: "sixth", x: 0.1, y: 10 },
  { label: "seventh", x: 0.2, y: 20 },
];

const drawn =
  (points: readonly ScatterPoint[], firstOpen = false) =>
  () => (
    <Scatter
      title="Pass rate against cost"
      named="Configuration"
      x={COST}
      y={RATE}
      points={points}
      firstOpen={firstOpen}
    />
  );

const without = (state: "loading" | "error" | "ready") => () => (
  <Scatter
    title="Pass rate against cost"
    named="Configuration"
    x={COST}
    y={RATE}
    points={[]}
    empty="No configuration reported a cost"
    state={
      state === "error"
        ? { kind: "error", message: "The report could not be read." }
        : { kind: state }
    }
  />
);

export const SCATTER_STATES: readonly BenchState[] = [
  { name: "Five", draw: drawn(FIVE) },
  { name: "One", draw: drawn(FIVE.slice(0, 1)) },
  {
    name: "At the ends of both axes",
    draw: drawn([
      { label: "nothing", x: 0, y: 0 },
      { label: "everything", x: 1, y: 100 },
    ]),
  },
  { name: "More than five", draw: drawn(SEVEN) },
  { name: "With its table", draw: drawn(FIVE, true) },
  { name: "Focus", force: "focus", draw: drawn(FIVE.slice(0, 2)) },
  { name: "Loading", draw: without("loading") },
  { name: "Empty", draw: without("ready") },
  { name: "Error", draw: without("error") },
  {
    name: "Long text",
    draw: drawn([
      { label: UNBROKEN, x: 0.2, y: 50 },
      { label: "fast", x: 0.1, y: 70 },
    ]),
  },
];
