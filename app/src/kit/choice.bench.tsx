import {
  LONG_TEXT,
  OnSurfaces,
  State,
  Touched,
  useHeld,
} from "../workbench/states.tsx";
import { Checkbox, OptionCards, RadioGroup, Switch } from "./choice.tsx";

const OPTIONS = [
  { value: "ask", label: "Ask first", detail: "A person answers each gate." },
  { value: "go", label: "Go on", detail: "Only a failure stops the task." },
];
const WITH_DISABLED = [
  ...OPTIONS,
  { value: "never", label: "Never", disabled: true },
];
const LONG = [{ value: "long", label: LONG_TEXT, detail: LONG_TEXT }];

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

const states = () => (
  <>
    <Touched of="switch on" draw={() => <Turns on />} />
    <Touched of="switch off" draw={() => <Turns on={false} />} />
    <State name="switch, disabled">
      <Switch label="Notify me" checked onChange={still} disabled />{" "}
      <Switch label="Notify me" checked={false} onChange={still} disabled />
    </State>
    <State name="switch, long text">
      <Turns on label={LONG_TEXT} />
    </State>
    <Touched
      of="checkbox selected"
      draw={() => <Checkbox label="Draft" defaultChecked />}
    />
    <Touched of="checkbox" draw={() => <Checkbox label="Draft" />} />
    <State name="checkbox, disabled">
      <Checkbox label="Draft" defaultChecked disabled />{" "}
      <Checkbox label="Draft" disabled />
    </State>
    <State name="checkbox, long text">
      <Checkbox label={LONG_TEXT} />
    </State>
    {[
      { of: "radio", Group: RadioGroup },
      { of: "option card", Group: OptionCards },
    ].map(({ of, Group }) => (
      <div key={of} className="bench-states">
        <Touched
          of={`${of}, one selected`}
          draw={() => <Asks Group={Group} />}
        />
        <State name={`${of}, nothing selected`}>
          <Asks Group={Group} from={null} />
        </State>
        <State name={`${of}, disabled`}>
          <Asks Group={Group} options={WITH_DISABLED} />
        </State>
        <State name={`${of}, long text`}>
          <Asks Group={Group} options={LONG} from="long" />
        </State>
      </div>
    ))}
  </>
);

export const ChoiceBench = () => <OnSurfaces states={states} />;
