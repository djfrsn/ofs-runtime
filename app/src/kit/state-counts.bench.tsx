import type { BenchState } from "../workbench/bench.tsx";
import { LONG } from "./samples.ts";
import { type StateCount, StateCounts } from "./state-counts.tsx";

const countsOf = (counts: readonly StateCount[]) => () => (
  <StateCounts counts={counts} empty="No task yet" />
);

const EVERY: readonly StateCount[] = [
  { tone: "bad", word: "failed", count: 1 },
  { tone: "warning", word: "open gates", count: 2 },
  { tone: "pending", word: "running", count: 3 },
  { tone: "neutral", word: "queued", count: 4 },
  { tone: "good", word: "done", count: 1204 },
];

export const STATE_COUNTS_STATES: readonly BenchState[] = [
  { name: "Every tone", draw: countsOf(EVERY) },
  {
    name: "Zeros are left out",
    draw: countsOf(
      EVERY.map((one) => ({
        ...one,
        count: one.tone === "good" ? one.count : 0,
      })),
    ),
  },
  { name: "All zero", draw: countsOf([]) },
  {
    name: "Long text",
    draw: countsOf([
      { tone: "warning", word: LONG, count: 2 },
      { tone: "good", word: "done", count: 3 },
    ]),
  },
];
