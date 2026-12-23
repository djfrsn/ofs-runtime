/**
 * What the Metrics page added to two parts that were there: a statistic with the value of the
 * period before, and a tab for what is not built. A section of its own, so that the lists of the
 * parts they belong to stay as they are.
 */
import { type BenchState, useHeld } from "../workbench/bench.tsx";
import { TASKS } from "./samples.ts";
import { Stat } from "./stat.tsx";
import { Tabs } from "./tabs.tsx";

const period = "the previous 7 days";
const tasks = { count: 12, to: TASKS };

const ITEMS = [
  { value: "reliability", label: "Reliability", content: "How tasks ended." },
  { value: "efficiency", label: "Efficiency", content: "", notBuilt: true },
];

function Views(props: { readonly look: "underline" | "pill" }) {
  const [value, setValue] = useHeld("reliability");
  return (
    <Tabs
      label="Kinds of measures"
      look={props.look}
      items={ITEMS}
      value={value}
      onChange={setValue}
    />
  );
}

const withBefore = (went: "up" | "down" | "level") => () => (
  <Stat
    label="Time to completion, median"
    value={252_000}
    text="4 min 12 s"
    detail="The middle time from the start of a task to its end."
    before={{ text: "3 min 40 s", went, in: period }}
    tasks={tasks}
  />
);

export const METRICS_PARTS_STATES: readonly BenchState[] = [
  { name: "Stat, up from the value before", draw: withBefore("up") },
  { name: "Stat, down from the value before", draw: withBefore("down") },
  { name: "Stat, as before", draw: withBefore("level") },
  {
    name: "Stat, nothing recorded before",
    draw: () => (
      <Stat
        label="Completed with no extra help"
        value={0.8}
        text="80%"
        before={{ text: null, in: period }}
      />
    ),
  },
  {
    name: "Stat, a value before and none now",
    draw: () => (
      <Stat
        label="Time to completion, median"
        value={null}
        before={{ text: "3 min 40 s", in: period }}
      />
    ),
  },
  {
    name: "Stat, what it means, focus",
    force: "focus",
    draw: withBefore("up"),
  },
  { name: "Tabs, one not built yet", draw: () => <Views look="underline" /> },
  {
    name: "Pill tabs, one not built yet",
    draw: () => <Views look="pill" />,
  },
];
