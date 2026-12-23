import {
  type BenchState,
  touched,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { type StateTab, StateTabs } from "./state-tabs.tsx";

const TABS: readonly StateTab[] = [
  { value: "all", label: "All tasks" },
  { value: "waiting", label: "Waiting on you", count: 1, waiting: true },
  { value: "running", label: "Running", count: 4 },
  { value: "queued", label: "Queued", count: 0 },
  { value: "failed", label: "Failed", count: 1204 },
  { value: "blocked", label: "Blocked", notBuilt: true },
];

const MANY: readonly StateTab[] = Array.from({ length: 24 }, (_, at) => ({
  value: String(at),
  label: `State number ${at + 1}`,
  count: at,
}));

function States(props: {
  readonly tabs?: readonly StateTab[];
  readonly from?: string;
  readonly flush?: boolean;
}) {
  const { tabs = TABS, from = "all", flush = false } = props;
  const [value, setValue] = useHeld(from);
  return (
    <StateTabs
      label="Tasks by state"
      tabs={tabs}
      value={value}
      onChange={setValue}
      flush={flush}
    />
  );
}

const STATE_TABS_STATES: readonly BenchState[] = [
  ...touched("one shown", () => <States />),
  {
    name: "the one that waits is shown",
    draw: () => <States from="waiting" />,
  },
  { name: "none shown", draw: () => <States from="no-such-state" /> },
  { name: "flush with a title over them", draw: () => <States flush /> },
  {
    name: "more than fit in a line",
    draw: () => <States tabs={MANY} from="3" />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  // The parts of a page that is one long list, which the Tasks page brought.
  {
    id: "state-tabs",
    title: "StateTabs",
    order: 440,
    states: STATE_TABS_STATES,
  },
];
