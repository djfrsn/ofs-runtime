import {
  LONG_TEXT,
  OnSurfaces,
  State,
  Touched,
  useHeld,
} from "../workbench/states.tsx";
import { Select } from "./select.tsx";

const OPTIONS = [
  { value: "auto", label: "Automatic" },
  { value: "high", label: "High" },
  { value: "low", label: "Low" },
  { value: "max", label: "Maximum", disabled: true },
];

type Drawn = Partial<Omit<Parameters<typeof Select>[0], "value" | "onChange">>;

function Effort(props: Drawn & { readonly from?: string | null }) {
  const { from = "high", ...rest } = props;
  const [value, setValue] = useHeld(from);
  return (
    <Select
      label="Effort"
      options={OPTIONS}
      {...rest}
      value={value}
      onChange={setValue}
    />
  );
}

const states = () => (
  <>
    <Touched of="select" draw={() => <Effort hint="For each stage." />} />
    <State name="nothing chosen">
      <Effort from={null} />
    </State>
    <State name="disabled">
      <Effort disabled />
    </State>
    <State name="error">
      <Effort from={null} error="Choose how much effort to spend." />
    </State>
    <State name="long text">
      <Effort from="long" options={[{ value: "long", label: LONG_TEXT }]} />
    </State>
    <State name="empty">
      <Effort from={null} label="Effort of no stage" options={[]} />
    </State>
  </>
);

/** Drawn once: two lists cannot be open together, for each takes the focus. */
const opened = () => (
  <State name="open">
    <div className="bench-room" data-size="large">
      <Effort defaultOpen />
    </div>
  </State>
);

export const SelectBench = () => (
  <>
    <OnSurfaces states={opened} on={["surface-canvas"]} />
    <OnSurfaces states={states} on={["surface-window", "surface-card"]} />
  </>
);
