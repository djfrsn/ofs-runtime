import {
  type BenchState,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Card } from "./card.tsx";
import {
  Empty,
  ErrorNotice,
  Loading,
  Stale,
  Unavailable,
} from "./data-state.tsx";
import { LONG } from "./samples.ts";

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

const DATA_STATES: readonly BenchState[] = [
  { name: "loading", draw: () => <Arrives /> },
  {
    name: "empty",
    draw: () => (
      <Empty
        what="No task is running."
        next="One starts when it is asked for."
        action={<Button>Start a task</Button>}
      />
    ),
  },
  { name: "stale", draw: () => <Ages /> },
  {
    name: "unavailable",
    draw: () => (
      <Unavailable
        what="The plugin does not answer."
        next="Its page is drawn again when it does. Check that it is started."
      />
    ),
  },
  {
    name: "error",
    draw: () => (
      <ErrorNotice
        what="The log cannot be read."
        next="Check that the folder is on this machine, then load it again."
        action={<Button>Load again</Button>}
      />
    ),
  },
  { name: "long text", draw: () => <ErrorNotice what={LONG} next={LONG} /> },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "data-state",
    title: "States of data",
    order: 170,
    states: DATA_STATES,
    narrow: true,
  },
];
