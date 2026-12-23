import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { FirstUse } from "./first-use.tsx";
import { Icon } from "./icon.tsx";
import { LONG } from "./samples.ts";

const actions = (
  <>
    <Button look="ghost" aria-disabled>
      <Icon name="blueprint" />
      Take the blueprint tour
    </Button>
    <Button look="primary">
      <Icon name="add" />
      Start a task
    </Button>
  </>
);

const FIRST_USE_STATES: readonly BenchState[] = [
  {
    name: "With the ways on and what will do the work",
    draw: () => (
      <FirstUse
        title="No tasks on this machine yet"
        text="Tasks you start from your terminal, and tasks an automation starts, show up in this list."
        actions={actions}
        foot={{ state: "ok", text: "Runner online · ready to pick up work" }}
      />
    ),
  },
  {
    name: "What will do the work is not ready",
    draw: () => (
      <FirstUse
        title="No tasks on this machine yet"
        text="Start one in your terminal."
        foot={{ state: "warn", text: "Runner not running" }}
      />
    ),
  },
  {
    name: "Words alone",
    draw: () => <FirstUse title="Nothing yet" text="It fills by itself." />,
  },
  {
    name: "Long text",
    draw: () => (
      <FirstUse
        title={LONG}
        text={LONG}
        actions={actions}
        foot={{ state: "ok", text: LONG }}
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "first-use", title: "FirstUse", order: 470, states: FIRST_USE_STATES },
];
