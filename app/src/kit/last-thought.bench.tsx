import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { LastThought } from "./last-thought.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const SHORT = "The test comes first.";
const TWO_LINES =
  "Two settings can share one name. If both keep the plain key, the second one is written over the first. That is what people see. Numbering from the second one keeps the first as it is, so what people chose still holds.";

const quote = (text: string) => () => (
  <LastThought text={text} to="#conversation" />
);

const STATES: readonly BenchState[] = [
  { name: "one line", draw: quote(SHORT) },
  { name: "more than two lines", draw: quote(TWO_LINES.repeat(3)) },
  { name: "hover", force: "hover", draw: quote(TWO_LINES) },
  { name: "focus", force: "focus", draw: quote(TWO_LINES) },
  { name: "long text", draw: quote(`${UNBROKEN} ${LONG}`) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "last-thought", title: "LastThought", states: STATES },
];
