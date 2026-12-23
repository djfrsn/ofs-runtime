import {
  type BenchState,
  touched,
  useHeld,
  type BenchSection,
  ANYWHERE,
} from "../workbench/bench.tsx";
import { Button, ButtonLink, IconButton, NotBuiltYet } from "./button.tsx";
import { Icon } from "./icon.tsx";
import { LONG, TASKS } from "./samples.ts";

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

const BUTTON_STATES: readonly BenchState[] = [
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
  {
    name: "small",
    draw: () => (
      <>
        <ButtonLink look="primary" size="small" text="Open" to={TASKS} />{" "}
        <Button size="small">Retry</Button>
      </>
    ),
  },
  {
    name: "large",
    draw: () => (
      <Button size="large">
        <Icon name="add" />
        Add a factory
      </Button>
    ),
  },
  ...touched("a link", () => <ButtonLink text="Open the task" to={TASKS} />),
  {
    name: "a link with an icon",
    draw: () => (
      <ButtonLink icon={<Icon name="clock" />} text="History" to={TASKS} />
    ),
  },
  {
    name: "a link back",
    draw: () => <ButtonLink back text="Tasks" to={TASKS} />,
  },
  {
    name: "not built yet",
    draw: () => <NotBuiltYet text="Review gate" about="checkout-limits" />,
  },
  {
    name: "primary, off and still focusable",
    draw: () => (
      <Button look="primary" aria-disabled>
        Open in editor
      </Button>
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

/** Apart from the others: its colour is that of a link, which is for the window and a card. */
const LINK_BUTTON_STATES: readonly BenchState[] = touched("link", () => (
  <Button look="link">Change</Button>
));

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "button",
    title: "Button",
    order: 10,
    states: BUTTON_STATES,
    ...ANYWHERE,
  },
  {
    id: "link-button",
    title: "Button in a line of text",
    order: 20,
    states: LINK_BUTTON_STATES,
  },
];
