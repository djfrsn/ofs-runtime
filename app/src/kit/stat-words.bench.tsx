import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { UNBROKEN } from "./samples.ts";
import { Stat } from "./stat.tsx";

/** A statistic with words: a line under its value, and an identifier in place of the number. */
const STAT_WORDS_STATES: readonly BenchState[] = [
  {
    name: "A note under the value",
    draw: () => (
      <Stat
        label="Pass rate"
        value={81}
        unit="%"
        note="Over every scorer's verdicts"
      />
    ),
  },
  {
    name: "A name as the value",
    draw: () => (
      <Stat
        label="Lowest scorer"
        value={null}
        name="pr-quality"
        note="79% pass rate"
      />
    ),
  },
  {
    name: "A long name",
    draw: () => (
      <Stat label="Lowest scorer" value={null} name={UNBROKEN} note="79%" />
    ),
  },
  {
    name: "A note and nothing recorded",
    draw: () => <Stat label="Pass rate" value={null} note="No verdict yet" />,
  },
  {
    name: "Not built yet",
    draw: () => (
      <Stat label="Scorer cost" value={null} notBuilt note="Not counted yet" />
    ),
  },
  {
    name: "A note while loading",
    draw: () => (
      <Stat
        label="Pass rate"
        value={null}
        state={{ kind: "loading" }}
        note="Over every scorer's verdicts"
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "stat-words",
    title: "Stat with words",
    // After the chart, where it stood in the list.
    order: 393,
    states: STAT_WORDS_STATES,
  },
];
