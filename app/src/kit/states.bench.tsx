import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { UNBROKEN } from "./samples.ts";
import {
  type ShownState,
  StateMarks,
  StatesPill,
  StateLine,
  StateLines,
  WhyRow,
} from "./states.tsx";

const EACH: readonly ShownState[] = [
  { name: "Tested", stand: "done", count: "3 of 3" },
  { name: "Merged", stand: "wait", count: "1 of 2" },
  { name: "Released", stand: "run", count: "0 of 1" },
  { name: "Checked", stand: "fail", count: "0 of 1" },
  { name: "Done", stand: "open", count: "0 of 2" },
];
const LONG: readonly ShownState[] = [
  {
    name: "Tested by every check there is, on each browser",
    stand: "done",
    count: "12 of 12",
  },
  { name: UNBROKEN, stand: "open", count: "Not needed" },
];

const pill = () => (
  <StatesPill
    state="warn"
    reached="Tested"
    word="Waiting on you"
    states={EACH}
  />
);

/** Held open in a room of its own, so that no two lie over one another. */
const opened = (reached: string, states: readonly ShownState[]) => (
  <div className="bench-room" data-size="list">
    <StatesPill
      state="warn"
      reached={reached}
      word="Waiting on you"
      states={states}
      shown
    />
  </div>
);

const STATES: readonly BenchState[] = [
  { name: "pill", draw: pill },
  { name: "pill, hover", force: "hover", draw: pill },
  { name: "pill, focus", force: "focus", draw: pill },
  {
    name: "pill, each colour",
    draw: () => (
      <>
        <StatesPill state="ok" word="Done" states={EACH} />{" "}
        <StatesPill state="run" word="Running" states={EACH} />{" "}
        <StatesPill state="fail" reached="Merged" word="Failed" states={EACH} />{" "}
        <StatesPill state="held" reached="Tested" word="Held" states={EACH} />{" "}
        <StatesPill state="none" word="Queued" states={EACH} />{" "}
        <StatesPill
          state="none"
          reached="Tested"
          word="Paused"
          icon="power"
          states={EACH}
        />
      </>
    ),
  },
  { name: "pill, open", draw: () => opened("Tested", EACH) },
  { name: "pill, open, long names", draw: () => opened(UNBROKEN, LONG) },
  {
    name: "lines, with a part that failed",
    draw: () => (
      <StateLines states={EACH.slice(0, 2)} title="Round 1" end="Tested">
        <StateLine
          part
          stand="fail"
          name="Checks on main"
          end="2 of 214 failed"
        />
      </StateLines>
    ),
  },
  {
    name: "marks",
    draw: () => <StateMarks states={EACH} reached="Tested" />,
  },
  {
    name: "marks, before the first",
    draw: () => <StateMarks states={EACH.slice(4)} reached={undefined} />,
  },
  {
    name: "marks, long name",
    draw: () => <StateMarks states={LONG} reached={LONG[0]?.name} />,
  },
  {
    name: "why",
    draw: () => (
      <WhyRow icon="again" title="Reopened" end="9m ago">
        Links into an exported note no longer open. {UNBROKEN}
      </WhyRow>
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "states", title: "States", order: 312, states: STATES },
];
