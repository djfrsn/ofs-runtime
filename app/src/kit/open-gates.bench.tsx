import { type BenchSection, type BenchState } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { TextArea } from "./field.tsx";
import { AnswerCards, GateActions, GateForm } from "./gate-card.tsx";
import { type OpenGate, OpenGates } from "./open-gates.tsx";
import { LONG_PULL, pullOf } from "./pull-samples.ts";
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

const PULLS = [
  gate("t-5", { pull: pullOf(145, "ready") }),
  gate("t-6", { text: "gift-message", pull: pullOf(144, "failed") }),
  ...LONG_ONES.map((one) => ({ ...one, id: "t-7", pull: LONG_PULL })),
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

/** A form as a page gives one: the answers, a note, and the button that sends them. */
const form = () => (
  <GateForm>
    <AnswerCards
      label="Your answer"
      choices={[
        { value: "approve", label: "approve" },
        { value: "reject", label: "reject" },
      ]}
      value="approve"
      onChange={() => undefined}
    />
    <TextArea
      label="Note"
      rows={2}
      placeholder="For example: ship it behind a flag."
    />
    <GateActions>
      <Button look="primary">Answer</Button>
    </GateActions>
  </GateForm>
);

/** Cards whose gates are answered where they are listed, with the form of `open` shown. */
const answerable = (gates: readonly OpenGate[], open?: string) => () => (
  <OpenGates
    label="Gates that wait"
    gates={gates}
    now={NOW}
    action="Review gate"
    empty="Nothing waiting on you"
    answering={{ open, onOpen: () => undefined, form: form() }}
  />
);

const STATES: readonly BenchState[] = [
  { name: "Rest", draw: listOf(SOME) },
  { name: "Hover", force: "hover", draw: listOf(ONE) },
  { name: "Focus", force: "focus", draw: listOf(ONE) },
  { name: "Pressed", force: "pressed", draw: listOf(ONE) },
  { name: "Empty", draw: listOf([]) },
  { name: "Long text", draw: listOf(LONG_ONES) },
  { name: "Answerable", draw: answerable(SOME) },
  { name: "Answerable, hover", force: "hover", draw: answerable(ONE) },
  { name: "Answerable, focus", force: "focus", draw: answerable(ONE) },
  { name: "Answerable, form shown", draw: answerable(SOME, "t-1") },
  { name: "Answerable, long text", draw: answerable(LONG_ONES, "t-4") },
  { name: "Pull requests", draw: listOf(PULLS) },
  { name: "Answerable, pull requests", draw: answerable(PULLS) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "open-gates", title: "OpenGates", states: STATES, on: ["window"] },
];
