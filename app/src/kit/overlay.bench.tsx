import {
  LONG_TEXT,
  OnSurfaces,
  State,
  useStage,
} from "../workbench/states.tsx";
import { Button } from "./button.tsx";
import { TextField } from "./field.tsx";
import { Dialog, DialogClose, Popover } from "./overlay.tsx";

const popovers = (surface: string) => (
  <>
    <State name="closed">
      <Popover trigger={<Button>Filter</Button>} title="Filter the tasks">
        <TextField label="Name holds" />
      </Popover>
    </State>
    <State name="open" wide>
      <div className="bench-room" data-size="large">
        <Popover
          trigger={<Button>Filter</Button>}
          title={`Filter on ${surface}`}
          open
        >
          <TextField label="Name holds" />
        </Popover>
      </div>
    </State>
    <State name="open, long text" wide>
      <div className="bench-room" data-size="large">
        <Popover
          trigger={<Button>Details</Button>}
          title={`Details on ${surface}`}
          open
        >
          {LONG_TEXT}
        </Popover>
      </div>
    </State>
  </>
);

/** The lightest and the darkest surface: more would not fit a window with each held open. */
export const PopoverBench = () => (
  <OnSurfaces states={popovers} on={["surface-window", "surface-canvas"]} />
);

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

const dialogs = () => (
  <>
    <State name="closed">
      <Dialog
        trigger={<Button>Cancel the task…</Button>}
        title="Cancel this task?"
        description="Its work so far is kept, and no further stage starts."
        actions={ACTIONS}
      />
    </State>
    <State name="open" wide>
      <Staged
        title="Cancel task 12?"
        description="Its work so far is kept, and no further stage starts."
        actions={ACTIONS}
      />
    </State>
    <State name="open, with a field in error" wide>
      <Staged title="Name the task">
        <TextField label="Name" error="Give the task a name." />
      </Staged>
    </State>
    <State name="open, long text" wide>
      <Staged
        title={LONG_TEXT}
        description={`${LONG_TEXT} ${LONG_TEXT}`}
        actions={ACTIONS}
      />
    </State>
  </>
);

export const DialogBench = () => (
  <OnSurfaces states={dialogs} on={["surface-window"]} />
);
