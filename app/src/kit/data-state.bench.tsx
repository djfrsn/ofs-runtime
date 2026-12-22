import { LONG_TEXT, OnSurfaces, State, useHeld } from "../workbench/states.tsx";
import { Button } from "./button.tsx";
import { Card } from "./card.tsx";
import {
  Empty,
  ErrorNotice,
  Loading,
  Stale,
  Unavailable,
} from "./data-state.tsx";

const TASKS = (
  <Card>
    <p>Fix login</p>
    <p>Write the release notes</p>
  </Card>
);

/** The data arrives when it is told to, in the space that was held for it. */
function Arrives() {
  const [here, setHere] = useHeld(false);
  return (
    <>
      <div data-part="view">
        {here ? TASKS : <Loading label="Loading the tasks" sizedBy={TASKS} />}
      </div>
      <Button look="ghost" onClick={() => setHere(!here)}>
        Turn
      </Button>
    </>
  );
}

/** Two times with other digits. */
const TIMES = [
  new Date("2026-12-22T14:02:11Z"),
  new Date("2026-12-22T10:48:56Z"),
] as const;

function Ages() {
  const [first, setFirst] = useHeld(true);
  return (
    <>
      <Stale lastGood={first ? TIMES[0] : TIMES[1]}>{TASKS}</Stale>
      <Button look="ghost" onClick={() => setFirst(!first)}>
        Turn
      </Button>
    </>
  );
}

const states = () => (
  <>
    <State name="loading">
      <Arrives />
    </State>
    <State name="empty">
      <Empty
        what="No task is running."
        next="One starts when it is asked for."
        action={<Button>Start a task</Button>}
      />
    </State>
    <State name="stale">
      <Ages />
    </State>
    <State name="unavailable">
      <Unavailable
        what="The plugin does not answer."
        next="Its page is drawn again when it does. Check that it is started."
      />
    </State>
    <State name="error">
      <ErrorNotice
        what="The log cannot be read."
        next="Check that the folder is on this machine, then load it again."
        action={<Button>Load again</Button>}
      />
    </State>
    <State name="long text">
      <ErrorNotice what={LONG_TEXT} next={LONG_TEXT} />
    </State>
  </>
);

export const DataStateBench = () => (
  <OnSurfaces states={states} on={["surface-window", "surface-card"]} />
);
