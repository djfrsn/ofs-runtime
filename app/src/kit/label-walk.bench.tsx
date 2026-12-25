import {
  type BenchSection,
  type BenchState,
  useHeld,
} from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import {
  Walk,
  WalkFoot,
  WalkLocked,
  WalkMeter,
  WalkQuestion,
  WalkSample,
  WalkSaved,
} from "./label-walk.tsx";
import { Link } from "./link.tsx";
import { LONG } from "./samples.ts";

const OPTIONS = [
  { value: "held", label: "Coverage held" },
  { value: "dropped", label: "Coverage dropped" },
  { value: "unsure", label: "Can't tell from this" },
];

const EVIDENCE = [
  "You are judging the whole task of task t-k3m9qa.",
  "",
  "### Task request",
  "Settings: remember the last opened folder between launches.",
  "",
  "### Check `tests` of stage `implement`: passed",
  "Command: `npm test`",
].join("\n");

const sample = (
  <WalkSample
    title="Task 15 of 20"
    request="Settings: remember the last opened folder between launches."
    checks={[
      { name: "tests", command: "npm test", passed: true },
      { name: "lint", command: "npm run lint", passed: false },
    ]}
    evidence={EVIDENCE}
  />
);

const before = (
  <>
    <WalkLocked text="What the judge said shows after the last task of the walk, for all of them at once." />
    <WalkFoot
      action={<Button look="ghost">Skip</Button>}
      hint="Press 1, 2 or 3 to answer"
    />
  </>
);

const saved = (
  <WalkSaved
    text="5 more to label. What the judge said shows after the last one."
    saved="Saved as your label: sam · in this app."
  >
    <Button look="primary">Next task</Button>
    <Link text="Open the task" to={{ kind: "inside", path: "/" }} small />
  </WalkSaved>
);

/** Answers at a click or a key, so a person and a test see the choice. */
function Asked() {
  const [chosen, setChosen] = useHeld<string | null>(null);
  return (
    <WalkQuestion
      question="Did coverage drop on the files this task changed?"
      options={OPTIONS}
      chosen={chosen}
      onChoose={chosen === null ? setChosen : undefined}
    >
      {chosen === null ? before : saved}
    </WalkQuestion>
  );
}

const STATES: readonly BenchState[] = [
  {
    name: "A sample and its question",
    only: "window",
    draw: () => <Walk side={<Asked />}>{sample}</Walk>,
  },
  {
    name: "Answered, and more to label",
    draw: () => (
      <WalkQuestion
        question="Did coverage drop on the files this task changed?"
        options={OPTIONS}
        chosen="dropped"
      >
        {saved}
      </WalkQuestion>
    ),
  },
  {
    name: "Labels with what they mean",
    draw: () => (
      <WalkQuestion
        question="Which label fits?"
        options={[
          {
            value: "solid",
            label: "solid",
            detail: "Correct, in scope, verified.",
          },
          { value: "weak", label: "weak", detail: "Wrong or unverified." },
        ]}
        chosen={null}
      >
        {before}
      </WalkQuestion>
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <Walk
        side={
          <WalkQuestion
            question={LONG}
            options={[{ value: "a", label: LONG, detail: LONG }]}
            chosen={null}
          >
            {before}
          </WalkQuestion>
        }
      >
        <WalkSample
          title={LONG}
          request={LONG}
          checks={[{ name: "a", command: LONG, passed: true }]}
          evidence={LONG}
        />
      </Walk>
    ),
  },
  {
    name: "How far: begun",
    draw: () => <WalkMeter done={14} total={20} state="validating" />,
  },
  {
    name: "How far: nothing yet",
    draw: () => <WalkMeter done={0} total={20} state="unvalidated" />,
  },
  {
    name: "How far: all",
    draw: () => (
      <WalkMeter done={20} total={20} state="validated">
        Tasks the judge failed: 10 · passed: 10
      </WalkMeter>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "label-walk", title: "Label walk", states: STATES },
];
