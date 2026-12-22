import { type BenchState, Held } from "../workbench/bench.tsx";
import { Progress } from "./progress.tsx";
import { LONG } from "./samples.ts";

const TOTAL = 8;

/** Goes on by one step for each press, so a person and a test see the fill. */
const stepping = (look: "bar" | "segments") => () => (
  <Held
    start={3}
    draw={(done, setDone) => (
      <>
        <Progress label="Stages done" look={look} done={done} total={TOTAL} />
        <button type="button" onClick={() => setDone((done + 1) % (TOTAL + 1))}>
          Next step of the {look}
        </button>
      </>
    )}
  />
);

export const PROGRESS_STATES: readonly BenchState[] = [
  { name: "Bar", draw: stepping("bar") },
  { name: "Segments", draw: stepping("segments") },
  {
    name: "Nothing done",
    draw: () => <Progress label="Stages done" done={0} total={5} />,
  },
  {
    name: "All done",
    draw: () => <Progress label="Stages done" done={5} total={5} />,
  },
  {
    name: "Total not known",
    draw: () => <Progress label="Rows read" done={1204} total={null} />,
  },
  {
    name: "Long text",
    draw: () => <Progress label={LONG} done={2} total={5} />,
  },
];
