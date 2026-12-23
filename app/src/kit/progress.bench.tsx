import {
  type BenchState,
  useHeld,
  type BenchSection,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Stack } from "./layout.tsx";
import { Progress } from "./progress.tsx";
import { LONG } from "./samples.ts";

const TOTAL = 8;

/** Goes on by one step for each press, so a person and a test see the fill. */
function Steps(props: { readonly look: "bar" | "segments" }) {
  const { look } = props;
  const [done, setDone] = useHeld(3);
  return (
    <Stack gap="small">
      <Progress label="Stages done" look={look} done={done} total={TOTAL} />
      <div>
        <Button dense onClick={() => setDone((done + 1) % (TOTAL + 1))}>
          Next step of the {look}
        </Button>
      </div>
    </Stack>
  );
}

const PROGRESS_STATES: readonly BenchState[] = [
  { name: "Bar", draw: () => <Steps look="bar" /> },
  { name: "Segments", draw: () => <Steps look="segments" /> },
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

export const SECTIONS: readonly BenchSection[] = [
  { id: "progress", title: "Progress", order: 270, states: PROGRESS_STATES },
];
