import {
  type BenchState,
  useHeld,
  type BenchSection,
  ANYWHERE,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { Badge, Chip, CountPill, SourcePill, StatusPill } from "./pill.tsx";
import { LONG } from "./samples.ts";

const STATES = ["ok", "fail", "run", "warn", "merge", "held"] as const;

/** A run that fails when it is told to: the word and the colour change together. */
function Changes() {
  const [failed, setFailed] = useHeld(false);
  return (
    <>
      <StatusPill state={failed ? "fail" : "run"} live />{" "}
      <Button look="ghost" onClick={() => setFailed(!failed)}>
        Change
      </Button>
    </>
  );
}

function Counts() {
  const [count, setCount] = useHeld(8);
  return (
    <>
      <CountPill count={count} label="open gates" />{" "}
      <Button look="ghost" onClick={() => setCount(count + 1)}>
        Count
      </Button>
    </>
  );
}

const PILL_STATES: readonly BenchState[] = [
  ...STATES.map((state) => ({
    name: state,
    draw: () => <StatusPill state={state} />,
  })),
  { name: "run, live", draw: () => <StatusPill state="run" live /> },
  {
    name: "with its own word",
    draw: () => <StatusPill state="warn" word="Waiting for review" />,
  },
  { name: "with no word", draw: () => <StatusPill state="fail" word="" /> },
  {
    name: "with a round dot",
    draw: () => <StatusPill state="fail" mark="dot" />,
  },
  {
    name: "the word alone",
    draw: () => (
      <>
        <StatusPill bare state="warn" /> <StatusPill bare state="held" />{" "}
        <StatusPill bare state="fail" />
      </>
    ),
  },
  { name: "turns from run to fail", draw: () => <Changes /> },
  { name: "badge", draw: () => <Badge text="Draft" /> },
  { name: "badge, identifier", draw: () => <Badge mono text="review" /> },
  { name: "count", draw: () => <Counts /> },
  {
    name: "count, large",
    draw: () => <CountPill count={1204} label="tasks" />,
  },
  {
    name: "count, over the most it writes out",
    draw: () => <CountPill count={140} label="open gates" most={99} />,
  },
  { name: "source", draw: () => <SourcePill source="GitHub" /> },
  {
    name: "chip",
    draw: () => <Chip text="Manual" detail="Started by hand" />,
  },
  {
    name: "long text",
    draw: () => (
      <>
        <StatusPill state="ok" word={LONG} />
        <Badge text={LONG} />
        <SourcePill source={LONG} />
        <Chip text={LONG} />
      </>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "pill",
    title: "Badge and pills",
    order: 80,
    states: PILL_STATES,
    ...ANYWHERE,
  },
];
