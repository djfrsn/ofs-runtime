import { type BenchState, touched, useHeld } from "../workbench/bench.tsx";
import { Button, IconButton } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { LONG } from "./samples.ts";

const LOOKS = ["primary", "secondary", "ghost"] as const;

/** Turns between its two labels, to see that its width holds. */
function Saves() {
  const [saving, setSaving] = useHeld(false);
  return (
    <>
      <Button loading={saving} loadingLabel="Saving the plan">
        Save
      </Button>{" "}
      <Button look="ghost" onClick={() => setSaving(!saving)}>
        Turn
      </Button>
    </>
  );
}

function Toggles() {
  const [on, setOn] = useHeld(true);
  return (
    <Button aria-pressed={on} onClick={() => setOn(!on)}>
      Show all
    </Button>
  );
}

const close = <Icon name="close" />;

export const BUTTON_STATES: readonly BenchState[] = [
  ...LOOKS.flatMap((look) =>
    touched(look, () => <Button look={look}>Start the task</Button>),
  ),
  ...LOOKS.map((look) => ({
    name: `${look}, disabled`,
    draw: () => (
      <Button look={look} disabled>
        Start the task
      </Button>
    ),
  })),
  ...LOOKS.map((look) => ({
    name: `${look}, loading`,
    draw: () => (
      <Button look={look} loading loadingLabel="Starting">
        Start the task
      </Button>
    ),
  })),
  {
    name: "dense",
    draw: () => (
      <>
        <Button look="primary" dense>
          Merge
        </Button>{" "}
        <Button dense>Retry</Button>
      </>
    ),
  },
  { name: "on until the next press", draw: () => <Toggles /> },
  { name: "turns to loading and back", draw: () => <Saves /> },
  { name: "long text", draw: () => <Button>{LONG}</Button> },
  ...touched("icon", () => <IconButton label="Close" icon={close} />),
  {
    name: "icon, disabled",
    draw: () => <IconButton label="Close" icon={close} disabled />,
  },
  {
    name: "icon, off and still focusable",
    draw: () => <IconButton label="Close" icon={close} aria-disabled />,
  },
];
