import { type BenchSection, type BenchState } from "../workbench/bench.tsx";
import { type OpenGate, OpenGates } from "./open-gates.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const NOW = "2026-03-08T15:00:00.000Z";

const minutesAgo = (minutes: number) =>
  new Date(Date.parse(NOW) - minutes * 60_000).toISOString();

const gate = (id: string, more: Partial<OpenGate>): OpenGate => ({
  id,
  to: { kind: "inside", path: `/storefront/tasks/${id}` },
  text: "checkout-limits",
  gate: "scope",
  question: "Is this the right scope for the change?",
  at: minutesAgo(12),
  ...more,
});

const ONE = [gate("t-1", {})];

const SOME = [
  ...ONE,
  gate("t-2", {
    text: "gift-message",
    gate: "ship",
    question: "Ship this change to the storefront?",
    at: minutesAgo(190),
  }),
  gate("t-3", { text: "tax-rounding", question: "", at: minutesAgo(0) }),
];

const LONG_ONES = [
  gate("t-4", {
    text: `checkout-limits-${UNBROKEN}`,
    gate: `scope-${UNBROKEN}`,
    question: `${LONG} ${LONG} ${LONG} <b>not bold</b> ${UNBROKEN}`,
    at: minutesAgo(60 * 30),
  }),
];

const listOf = (gates: readonly OpenGate[]) => () => (
  <OpenGates
    label="Gates that wait"
    gates={gates}
    now={NOW}
    action="Review gate"
    empty="Nothing waiting on you"
  />
);

const STATES: readonly BenchState[] = [
  { name: "Rest", draw: listOf(SOME) },
  { name: "Hover", force: "hover", draw: listOf(ONE) },
  { name: "Focus", force: "focus", draw: listOf(ONE) },
  { name: "Pressed", force: "pressed", draw: listOf(ONE) },
  { name: "Empty", draw: listOf([]) },
  { name: "Long text", draw: listOf(LONG_ONES) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "open-gates", title: "OpenGates", states: STATES, on: ["window"] },
];
