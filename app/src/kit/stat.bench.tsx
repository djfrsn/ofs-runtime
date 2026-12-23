import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { LONG, TASKS } from "./samples.ts";
import { Stat } from "./stat.tsx";

const against = "the previous 7 days";
const tasks = { count: 1204, to: TASKS };

const whole = () => (
  <Stat
    label="Cost"
    value={1204.5}
    unit="USD"
    change={{ by: 12, unit: "%", against }}
    tasks={tasks}
  />
);

const STAT_STATES: readonly BenchState[] = [
  { name: "Up", draw: whole },
  {
    name: "Down",
    draw: () => <Stat label="Failed" value={3} change={{ by: -2, against }} />,
  },
  {
    name: "Unchanged",
    draw: () => <Stat label="Failed" value={3} change={{ by: 0, against }} />,
  },
  { name: "Value alone", draw: () => <Stat label="Tasks" value={42} /> },
  { name: "Hover", force: "hover", draw: whole },
  { name: "Focus", force: "focus", draw: whole },
  { name: "Pressed", force: "pressed", draw: whole },
  {
    name: "Loading",
    draw: () => (
      <Stat
        label="Cost"
        value={null}
        state={{ kind: "loading" }}
        holds={["change", "tasks"]}
      />
    ),
  },
  {
    name: "Empty",
    draw: () => <Stat label="Reverted later" value={null} />,
  },
  {
    name: "Error",
    draw: () => (
      <Stat
        label="Cost"
        value={null}
        state={{
          kind: "error",
          message: "The store could not be read. Reload the page.",
        }}
      />
    ),
  },
  {
    name: "Long text",
    draw: () => <Stat label={LONG} value={1234567890.12} unit="input tokens" />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "stat", title: "Stat", order: 280, states: STAT_STATES },
];
