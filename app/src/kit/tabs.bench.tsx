import {
  LONG_TEXT,
  OnSurfaces,
  State,
  Touched,
  useHeld,
} from "../workbench/states.tsx";
import { Tabs } from "./tabs.tsx";

const ITEMS = [
  { value: "log", label: "Log", content: "What the stage did." },
  { value: "changes", label: "Changes", content: "What it changed." },
  { value: "checks", label: "Checks", content: "What was checked." },
];
const WITH_DISABLED = [
  ...ITEMS,
  { value: "cost", label: "Cost", content: "", disabled: true },
];
const LONG = [
  { value: "log", label: LONG_TEXT, content: LONG_TEXT },
  ...ITEMS.slice(1),
];

function Views(props: {
  readonly look: "underline" | "pill";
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

const states = () =>
  (["underline", "pill"] as const).map((look) => (
    <div key={look} className="bench-states">
      <Touched
        of={`${look}, one selected`}
        draw={() => <Views look={look} />}
      />
      <State name={`${look}, disabled`}>
        <Views look={look} items={WITH_DISABLED} />
      </State>
      <State name={`${look}, long text`}>
        <Views look={look} items={LONG} />
      </State>
    </div>
  ));

export const TabsBench = () => <OnSurfaces states={states} />;
