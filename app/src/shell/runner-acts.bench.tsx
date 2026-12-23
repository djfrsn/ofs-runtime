import {
  type BenchSection,
  type BenchState,
  useStage,
} from "../workbench/bench.tsx";
import type { RunnerData } from "../data/runner.ts";
import { Button } from "../kit/button.tsx";
import { StopDialog } from "./runner-acts.tsx";

const RUNNER: RunnerData = {
  now: "2026-03-01T10:00:00.000Z",
  alive: true,
  pid: 48213,
  startedAt: "2026-03-01T08:00:00.000Z",
  running: 2,
  limit: 4,
  serves: false,
};

/** The question held open in a box of its own: over the page it would hide the others. */
function Asked({ runner }: { readonly runner: RunnerData }) {
  const stage = useStage();
  return (
    <div ref={stage} className="bench-stage">
      <StopDialog
        runner={runner}
        stage={stage}
        trigger={<Button>Stop runner</Button>}
        give={() => {}}
      />
    </div>
  );
}

const STATES: readonly BenchState[] = [
  { name: "asked, two tasks run", draw: () => <Asked runner={RUNNER} /> },
  {
    name: "asked, no task runs",
    draw: () => <Asked runner={{ ...RUNNER, running: 0 }} />,
  },
  {
    name: "asked of the runner that serves this page",
    draw: () => <Asked runner={{ ...RUNNER, serves: true }} />,
  },
  {
    name: "asked while it stops after its running steps",
    draw: () => <Asked runner={{ ...RUNNER, stopping: "after-steps" }} />,
  },
];

/** The buttons themselves are on the Dashboard's states: they need a server to ask. */
export const SECTIONS: readonly BenchSection[] = [
  {
    id: "runner-stop",
    title: "Stopping the runner",
    states: STATES,
    on: ["window"],
  },
];
