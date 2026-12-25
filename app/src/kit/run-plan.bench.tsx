import {
  type BenchSection,
  type BenchState,
  useHeld,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Section } from "./card.tsx";
import { Link } from "./link.tsx";
import {
  Estimate,
  PlanActs,
  PlanFoot,
  PlanRows,
  Stepper,
} from "./run-plan.tsx";
import { LONG } from "./samples.ts";

const TASKS = [
  {
    value: "scroll",
    label: "Fix preview scroll restore",
    detail: "2 checks decide a trial",
    end: "markdown-app @ 3f9c2e1",
  },
  {
    value: "tags",
    label: "Add tag autocomplete",
    detail: "1 check decides a trial",
    end: "markdown-app @ a71d0b4",
  },
  { value: "long", label: LONG, detail: LONG, end: LONG },
  {
    value: "unchecked",
    label: "Keep the draft of a comment",
    detail: "Original by a person",
    end: "markdown-app @ 5d1e8a0",
    off: "faults: 1 of 4 faults was not noticed",
  },
];

function Picked(props: { readonly on: string }) {
  const [chosen, setChosen] = useHeld<ReadonlySet<string>>(
    new Set(["scroll", "tags"]),
  );
  return (
    <Section
      title="Tasks"
      name={`Tasks, on the ${props.on}`}
      look="rows"
      beside="2 of 4 chosen"
    >
      <PlanRows
        items={TASKS}
        chosen={chosen}
        onToggle={(value) => {
          const next = new Set(chosen);
          if (!next.delete(value)) next.add(value);
          setChosen(next);
        }}
      />
      <PlanFoot>
        <Button look="link">Show 16 more</Button>
      </PlanFoot>
    </Section>
  );
}

function Counted(props: { readonly from: number }) {
  const [value, setValue] = useHeld(props.from);
  return (
    <Stepper
      label="Trials per task"
      value={value}
      min={1}
      max={3}
      onChange={setValue}
    />
  );
}

const out = <Link text="Cancel" to={{ kind: "inside", path: "/" }} small />;

const STATES: readonly BenchState[] = [
  { name: "Rows to take or leave", draw: (on) => <Picked on={on} /> },
  { name: "A count in the middle", draw: () => <Counted from={2} /> },
  { name: "A count at its least", draw: () => <Counted from={1} /> },
  { name: "A count at its most", draw: () => <Counted from={3} /> },
  {
    name: "An estimate",
    draw: () => (
      <Estimate
        title="Estimate"
        figure={{
          value: "≈ $40.00",
          from: "From what these configurations cost before",
        }}
        lines={[
          {
            label: "careful",
            mono: true,
            detail: "$1.50 a trial, from 12 past trials",
            value: "≈ $27.00",
          },
          { label: "Trials", value: "36" },
          { label: "Run time, 4 side by side", value: "~2h 10m" },
        ]}
      />
    ),
  },
  {
    name: "No estimate",
    draw: () => (
      <Estimate
        title="Estimate"
        figure={{ value: "No estimate", from: LONG }}
        lines={[
          { label: LONG, mono: true, detail: LONG, value: "Not known" },
          { label: "Trials", value: "0" },
        ]}
        note={LONG}
      />
    ),
  },
  {
    name: "What starts it",
    draw: () => (
      <PlanActs out={out}>
        <Button look="primary">Queue benchmark run</Button>
      </PlanActs>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "run-plan", title: "Run plan", states: STATES },
];
