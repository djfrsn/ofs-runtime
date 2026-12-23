import {
  type BenchState,
  touched,
  useHeld,
  type BenchSection,
  ANYWHERE,
} from "../workbench/bench.tsx";
import { Checkbox, OptionCards, RadioGroup, Switch } from "./choice.tsx";
import { LONG } from "./samples.ts";

const OPTIONS = [
  { value: "ask", label: "Ask first", detail: "A person answers each gate." },
  { value: "go", label: "Go on", detail: "Only a failure stops the task." },
];
const WITH_DISABLED = [
  ...OPTIONS,
  { value: "never", label: "Never", disabled: true },
];
const LONG_OPTION = [{ value: "long", label: LONG, detail: LONG }];

/** A switch that starts on or off. */
function Turns(props: { readonly on: boolean; readonly label?: string }) {
  const [on, setOn] = useHeld(props.on);
  return (
    <Switch
      label={props.label ?? "Notify me"}
      checked={on}
      onChange={() => setOn(!on)}
    />
  );
}

const still = () => {};

function Asks(props: {
  readonly Group: typeof RadioGroup;
  readonly options?: typeof WITH_DISABLED;
  readonly from?: string | null;
}) {
  const { Group, options = OPTIONS, from = "ask" } = props;
  const [value, setValue] = useHeld(from);
  return (
    <Group
      legend="At a gate"
      options={options}
      value={value}
      onChange={setValue}
    />
  );
}

const asked = (of: string, Group: typeof RadioGroup): BenchState[] => [
  ...touched(`${of}, one selected`, () => <Asks Group={Group} />),
  {
    name: `${of}, nothing selected`,
    draw: () => <Asks Group={Group} from={null} />,
  },
  {
    name: `${of}, disabled`,
    draw: () => <Asks Group={Group} options={WITH_DISABLED} />,
  },
  {
    name: `${of}, long text`,
    draw: () => <Asks Group={Group} options={LONG_OPTION} from="long" />,
  },
];

const CHOICE_STATES: readonly BenchState[] = [
  ...touched("switch on", () => <Turns on />),
  ...touched("switch off", () => <Turns on={false} />),
  {
    name: "switch, disabled",
    draw: () => (
      <>
        <Switch label="Notify me" checked onChange={still} disabled />{" "}
        <Switch label="Notify me" checked={false} onChange={still} disabled />
      </>
    ),
  },
  { name: "switch, long text", draw: () => <Turns on label={LONG} /> },
  ...touched("checkbox selected", () => (
    <Checkbox label="Draft" defaultChecked />
  )),
  ...touched("checkbox", () => <Checkbox label="Draft" />),
  {
    name: "checkbox, disabled",
    draw: () => (
      <>
        <Checkbox label="Draft" defaultChecked disabled />{" "}
        <Checkbox label="Draft" disabled />
      </>
    ),
  },
  { name: "checkbox, long text", draw: () => <Checkbox label={LONG} /> },
  ...asked("radio", RadioGroup),
  ...asked("option card", OptionCards),
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "choice",
    title: "Switch, checkbox, radio",
    order: 50,
    states: CHOICE_STATES,
    ...ANYWHERE,
  },
];
