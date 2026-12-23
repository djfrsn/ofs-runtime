import {
  type BenchState,
  touched,
  useHeld,
  type BenchSection,
  ANYWHERE,
} from "../workbench/bench.tsx";
import { LONG } from "./samples.ts";
import { Tabs } from "./tabs.tsx";

type Look = "underline" | "pill";

const ITEMS = [
  { value: "log", label: "Log", content: "What the stage did." },
  { value: "changes", label: "Changes", content: "What it changed." },
  { value: "checks", label: "Checks", content: "What was checked." },
];
const WITH_DISABLED = [
  ...ITEMS,
  {
    value: "cost",
    label: "Cost",
    content: "",
    disabled: true,
    hint: "Not built yet",
  },
];
const WITH_LONG = [
  { value: "log", label: LONG, content: LONG },
  ...ITEMS.slice(1),
];

function Views(props: {
  readonly look: Look;
  readonly items?: typeof WITH_DISABLED;
}) {
  const [value, setValue] = useHeld("log");
  return (
    <Tabs
      label="Parts of the stage"
      look={props.look}
      items={props.items ?? ITEMS}
      value={value}
      onChange={setValue}
    />
  );
}

const statesOf = (look: Look): BenchState[] => [
  ...touched(`${look}, one selected`, () => <Views look={look} />),
  {
    name: `${look}, disabled`,
    draw: () => <Views look={look} items={WITH_DISABLED} />,
  },
  {
    name: `${look}, long text`,
    draw: () => <Views look={look} items={WITH_LONG} />,
  },
];

const TABS_STATES: readonly BenchState[] = [
  ...statesOf("underline"),
  ...statesOf("pill"),
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "tabs", title: "Tabs", order: 70, states: TABS_STATES, ...ANYWHERE },
];
