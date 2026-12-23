import {
  type BenchState,
  touched,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { LONG } from "./samples.ts";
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

const SELECT_STATES: readonly BenchState[] = [
  // Two lists cannot be open together, for each takes the focus.
  {
    name: "open",
    only: "window",
    draw: () => (
      <div className="bench-room" data-size="large">
        <Effort defaultOpen />
      </div>
    ),
  },
  ...touched("select", () => <Effort hint="For each stage." />),
  { name: "nothing chosen", draw: () => <Effort from={null} /> },
  { name: "disabled", draw: () => <Effort disabled /> },
  {
    name: "error",
    draw: () => <Effort from={null} error="Choose how much effort to spend." />,
  },
  {
    name: "long text",
    draw: () => (
      <Effort from="long" options={[{ value: "long", label: LONG }]} />
    ),
  },
  {
    name: "empty",
    draw: () => <Effort from={null} label="Effort of no stage" options={[]} />,
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "select",
    title: "Select",
    order: 40,
    states: SELECT_STATES,
    narrow: true,
  },
];
