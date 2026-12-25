import {
  type BenchSection,
  type BenchState,
  touched,
  useHeld,
} from "../workbench/bench.tsx";
import { LONG, UNBROKEN } from "./samples.ts";
import { Select } from "./select.tsx";

const REPEATS = [
  { value: "hour", label: "Every hour" },
  { value: "day", label: "Every day" },
  { value: "monday", label: "Every Monday" },
  { value: "landing", label: "After each landing", off: "Not built yet" },
];

/** One that holds what is chosen in it. */
function Held(props: { readonly hint?: string }) {
  const [value, setValue] = useHeld("day");
  return (
    <Select
      label="Repeat"
      {...props}
      options={REPEATS}
      value={value}
      onChange={setValue}
    />
  );
}

const STATES: readonly BenchState[] = [
  ...touched("select", () => <Held hint="How often it looks." />),
  { name: "select, one that cannot be chosen", draw: () => <Held /> },
  {
    name: "select, optional",
    draw: () => (
      <Select label="Repeat" optional options={REPEATS} value="day" />
    ),
  },
  {
    name: "select, disabled",
    draw: () => (
      <Select
        label="Start at stage"
        mono
        off="Not built yet"
        options={[{ value: "triage", label: "triage" }]}
        value="triage"
      />
    ),
  },
  {
    name: "select, error",
    draw: () => (
      <Select
        label="Scorer"
        error="Choose a scorer."
        options={[{ value: "", label: "Choose a scorer" }]}
        value=""
      />
    ),
  },
  {
    name: "select, long text",
    draw: () => (
      <Select
        label={LONG}
        hint={LONG}
        options={[{ value: "long", label: `${UNBROKEN} ${LONG}` }]}
        value="long"
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "select", title: "Select", states: STATES, narrow: true },
];
