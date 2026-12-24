import {
  type BenchSection,
  type BenchState,
  useHeld,
} from "../workbench/bench.tsx";
import { Section } from "./card.tsx";
import { Link } from "./link.tsx";
import { Off } from "./off.tsx";
import { Estimate, PlanFoot, PlanRows, Stepper } from "./run-plan.tsx";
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
      beside="2 of 3 selected"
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
        <Off
          text="Add configuration"
          about="a configuration"
          look="link"
          icon="add"
        />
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

const act = (
  <Off
    text="Queue benchmark run"
    about="nothing of the runtime takes a queued benchmark yet"
    look="primary"
    size="full"
  />
);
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
        figures={[
          { value: "36", unit: "trials" },
          { value: "~2h 10m", unit: "on this machine" },
        ]}
        lines={[
          { label: "Cost", value: "≥ $40.00 local estimate", strong: true },
          { label: "Formula", value: "6 tasks × 3 configs × 2" },
        ]}
        note="Cost is a local estimate from earlier runs and reads as a lower bound."
        out={out}
      >
        {act}
      </Estimate>
    ),
  },
  {
    name: "No estimate",
    draw: () => (
      <Estimate
        title="Estimate"
        figures={[
          { value: "0", unit: "trials" },
          { value: "—", unit: "no time estimate" },
        ]}
        lines={[
          { label: "Cost", value: "No estimate", strong: true },
          { label: "Formula", value: LONG },
        ]}
        note={LONG}
        out={out}
      >
        {act}
      </Estimate>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "run-plan", title: "Run plan", states: STATES },
];
