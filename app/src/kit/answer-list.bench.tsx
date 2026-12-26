import { type BenchSection, type BenchState } from "../workbench/bench.tsx";
import { AnswerList, type AnswerRow } from "./answer-list.tsx";
import { Button } from "./button.tsx";
import { LONG_PULL, pullOf } from "./pull-samples.ts";
import { LONG, UNBROKEN } from "./samples.ts";

const NOW = "2026-03-08T15:00:00.000Z";

const hoursAgo = (hours: number) =>
  new Date(Date.parse(NOW) - hours * 3_600_000).toISOString();

const row = (id: string, more: Partial<AnswerRow>): AnswerRow => ({
  id,
  to: { kind: "inside", path: `/storefront/tasks/${id}` },
  text: "gift-message",
  gate: "ship",
  answer: "approve",
  question: "Ship this change to the storefront?",
  who: { kind: "person", name: "alex", how: "in a terminal" },
  at: hoursAgo(1),
  waited: "12m",
  ...more,
});

const ROWS: readonly AnswerRow[] = [
  row("t-1", {
    sent: "on",
    start: {
      kind: "agent",
      name: "Agent",
      more: "MCP",
      detail: "Started by an agent through an agent's session",
    },
  }),
  row("t-2", {
    text: "tax-rounding",
    gate: "scope",
    who: {
      kind: "other",
      name: "triage-bot",
      how: "a delegate, not a person",
    },
    note: "The issue has the label ready-to-build.",
    start: {
      kind: "automation",
      name: "nightly",
      more: "Schedule",
      detail: "Started by the schedule of nightly",
    },
    at: hoursAgo(3),
  }),
  row("t-3", {
    text: "search-index",
    gate: "spec-review",
    answer: "reject",
    sent: "back",
    note: "Name the currency in the message a buyer sees.",
    at: hoursAgo(30),
  }),
  row("t-4", {
    text: "checkout-limits",
    answer: "Answered",
    who: { kind: "none", how: "Who answered was not recorded" },
    note: "Go on.",
    at: hoursAgo(24 * 9),
    waited: undefined,
  }),
  row("t-5", {
    text: "refund-window",
    who: {
      kind: "none",
      name: "human",
      how: "whether a person typed it was not recorded",
    },
    at: null,
  }),
];

/** Words that look like markup, and more of them than a row shows. */
const MARKUP =
  '<img src=x onerror="alert(1)"> **not bold** [a link](https://example.com)\n<script>alert(2)</script>';

const LONG_ROWS: readonly AnswerRow[] = [
  row("t-6", {
    text: `gift-message-${UNBROKEN}`,
    gate: `ship-${UNBROKEN}`.slice(0, 60),
    answer: `approve-${UNBROKEN}`,
    sent: "back",
    who: { kind: "other", name: `triage-bot-${UNBROKEN}`, how: LONG },
    note: `${LONG} ${LONG} ${LONG} ${LONG}`,
  }),
  row("t-7", { note: MARKUP }),
  row("t-8", {
    note: "One.\nTwo.\nThree.\nFour.\nFive, which is cut.\nSix.",
  }),
];

const more = <Button size="row">Show 20 more</Button>;

const STATES: readonly BenchState[] = [
  {
    name: "Rest",
    draw: () => (
      <AnswerList
        label="Answered gates"
        rows={ROWS}
        now={NOW}
        foot="Showing 5 of 44 answered gates"
        more={more}
      />
    ),
  },
  {
    name: "Hover",
    force: "hover",
    draw: () => (
      <AnswerList
        label="Answered gates, under the pointer"
        rows={ROWS.slice(0, 1)}
        now={NOW}
        foot="Showing 1 of 1 answered gate"
      />
    ),
  },
  {
    name: "Focus",
    force: "focus",
    draw: () => (
      <AnswerList
        label="Answered gates, with the focus"
        rows={LONG_ROWS.slice(2)}
        now={NOW}
        foot="Showing 1 of 1 answered gate"
      />
    ),
  },
  {
    name: "Long text",
    draw: () => (
      <AnswerList
        label="Answered gates with long text"
        rows={LONG_ROWS}
        now={NOW}
        foot="Showing 3 of 3 answered gates"
      />
    ),
  },
  {
    name: "Pull requests",
    draw: () => (
      <AnswerList
        label="Answered gates with pull requests"
        rows={[
          row("t-9", { sent: "on", pull: pullOf(146, "merged") }),
          row("t-10", { text: "tax-rounding", pull: pullOf(143, "running") }),
          row("t-11", { text: LONG, note: LONG, pull: LONG_PULL }),
        ]}
        now={NOW}
        foot="Showing 3 of 3 answered gates"
      />
    ),
  },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "answer-list", title: "AnswerList", states: STATES, on: ["window"] },
];
