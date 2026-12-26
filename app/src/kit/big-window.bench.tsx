import {
  type BenchSection,
  type BenchState,
  useHeld,
  useStage,
} from "../workbench/bench.tsx";
import { BigWindow, BigWindowTitle } from "./big-window.tsx";
import { Button } from "./button.tsx";
import { LONG } from "./samples.ts";

const LINES = Array.from({ length: 40 }, (_, at) => `Line ${at + 1}`);

const Held = () => (
  <>
    <BigWindowTitle>One thing, in full</BigWindowTitle>
    {LINES.map((line) => (
      <p key={line}>{line}</p>
    ))}
  </>
);

function Staged({ head, title }: { head: string; title: string }) {
  const stage = useStage();
  const body = useStage();
  return (
    <div ref={stage} className="bench-stage" data-size="large">
      <BigWindow
        open
        onClose={() => {}}
        head={head}
        body={body}
        backTo={() => null}
        stage={stage}
      >
        <BigWindowTitle>{title}</BigWindowTitle>
      </BigWindow>
    </div>
  );
}

function Opens() {
  const [open, setOpen] = useHeld(false);
  const body = useStage();
  const [button, setButton] = useHeld<HTMLElement | null>(null);
  return (
    <>
      <Button
        onClick={({ currentTarget }) => {
          setButton(currentTarget);
          setOpen(true);
        }}
      >
        Read it in full
      </Button>
      <BigWindow
        open={open}
        onClose={() => setOpen(false)}
        head="Where it is"
        body={body}
        backTo={() => button}
      >
        <Held />
      </BigWindow>
    </>
  );
}

const STATES: readonly BenchState[] = [
  {
    name: "open",
    draw: () => <Staged head="Search / Palette" title="Filter by folder" />,
  },
  { name: "long text", draw: () => <Staged head={LONG} title={LONG} /> },
  { name: "opens over the page", draw: () => <Opens /> },
];

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "big-window",
    title: "Large window",
    order: 131,
    states: STATES,
    on: ["window"],
  },
];
