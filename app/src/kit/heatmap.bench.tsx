import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Heatmap } from "./heatmap.tsx";
import { UNBROKEN } from "./samples.ts";

const COLUMNS = ["careful", "thrifty", "fast"];

const ROWS = [
  { label: "hello", values: [1, 0.67, 0.33] },
  { label: "greeting", values: [0.9, 0.5, 0] },
  { label: "export", values: [0.75, 0.2, null] },
];

/** A row of every step of the ramp, and one of what stands between two of them. */
const STEPS = [
  { label: "each step", values: [0, 0.2, 0.4, 0.6, 0.8] },
  { label: "its end", values: [0.19, 0.39, 0.59, 0.79, 1] },
];

const HEATMAP_STATES: readonly BenchState[] = [
  {
    name: "Three by three",
    draw: () => (
      <Heatmap
        title="Trials passed"
        axis="Task"
        columns={COLUMNS}
        rows={ROWS}
      />
    ),
  },
  {
    name: "Every step",
    draw: () => (
      <Heatmap
        title="Every step of the ramp"
        axis="Row"
        columns={["first", "second", "third", "fourth", "fifth"]}
        rows={STEPS}
      />
    ),
  },
  {
    name: "Loading",
    draw: () => (
      <Heatmap
        title="Trials passed"
        axis="Task"
        columns={[]}
        rows={[]}
        state={{ kind: "loading" }}
      />
    ),
  },
  {
    name: "Empty",
    draw: () => (
      <Heatmap
        title="Trials passed"
        axis="Task"
        columns={[]}
        rows={[]}
        empty="No trial was decided by a check"
      />
    ),
  },
  {
    name: "Error",
    draw: () => (
      <Heatmap
        title="Trials passed"
        axis="Task"
        columns={[]}
        rows={[]}
        state={{
          kind: "error",
          message: "The report could not be read. Reload the page.",
        }}
      />
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <Heatmap
        title={`Trials passed ${UNBROKEN}`}
        axis="Task"
        columns={[UNBROKEN, "fast"]}
        rows={[{ label: UNBROKEN, values: [0.5, 1] }]}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "heatmap",
    title: "Heatmap",
    // After the chart, where it stood in the list.
    order: 392,
    states: HEATMAP_STATES,
  },
];
