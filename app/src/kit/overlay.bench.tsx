import {
  type BenchState,
  useStage,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { TextField } from "./field.tsx";
import { Dialog, DialogClose, Popover } from "./overlay.tsx";
import { LONG } from "./samples.ts";

const POPOVER_STATES: readonly BenchState[] = [
  {
    name: "closed",
    draw: () => (
      <Popover trigger={<Button>Filter</Button>} title="Filter the tasks">
        <TextField label="Name holds" />
      </Popover>
    ),
  },
  {
    name: "open",
    draw: (surface) => (
      <div className="bench-room" data-size="large">
        <Popover
          trigger={<Button>Filter</Button>}
          title={`Filter on ${surface}`}
          open
        >
          <TextField label="Name holds" />
        </Popover>
      </div>
    ),
  },
  {
    name: "open, long text",
    draw: (surface) => (
      <div className="bench-room" data-size="large">
        <Popover
          trigger={<Button>Details</Button>}
          title={`Details on ${surface}`}
          open
        >
          {LONG}
        </Popover>
      </div>
    ),
  },
];

const ACTIONS = (
  <>
    <DialogClose>
      <Button>Keep it</Button>
    </DialogClose>
    <DialogClose>
      <Button look="primary">Cancel the task</Button>
    </DialogClose>
  </>
);

type Drawn = Omit<Parameters<typeof Dialog>[0], "trigger" | "stage">;

/** A dialog held open in a box of its own: over the page it would hide the others. */
function Staged(props: Drawn) {
  const stage = useStage();
  return (
    <div ref={stage} className="bench-stage">
      <Dialog {...props} stage={stage} trigger={<Button>Open</Button>} />
    </div>
  );
}

const DIALOG_STATES: readonly BenchState[] = [
  {
    name: "closed",
    draw: () => (
      <Dialog
        trigger={<Button>Cancel the task…</Button>}
        title="Cancel this task?"
        description="Its work so far is kept, and no further stage starts."
        actions={ACTIONS}
      />
    ),
  },
  {
    name: "open",
    draw: () => (
      <Staged
        title="Cancel task 12?"
        description="Its work so far is kept, and no further stage starts."
        actions={ACTIONS}
      />
    ),
  },
  {
    name: "open, with a field in error",
    draw: () => (
      <Staged title="Name the task">
        <TextField label="Name" error="Give the task a name." />
      </Staged>
    ),
  },
  {
    name: "open, long text",
    draw: () => (
      <Staged title={LONG} description={`${LONG} ${LONG}`} actions={ACTIONS} />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  // The lightest and the darkest: more would not fit a window with each held open.
  {
    id: "popover",
    title: "Popover",
    order: 100,
    states: POPOVER_STATES,
    on: ["window", "canvas"],
  },
  {
    id: "dialog",
    title: "Dialog",
    order: 110,
    states: DIALOG_STATES,
    on: ["window"],
  },
];
