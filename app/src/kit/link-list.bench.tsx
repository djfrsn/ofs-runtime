import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { Button } from "./button.tsx";
import { LinkList, type LinkRow } from "./link-list.tsx";
import { EACH_PULL, LONG_PULL } from "./pull-samples.ts";
import { LONG, TASKS, TITLES, UNBROKEN } from "./samples.ts";

const NOW = "2026-01-15T10:42:00.000Z";

const ROWS: readonly LinkRow[] = [
  {
    id: "1",
    to: TASKS,
    text: "checkout-limits",
    ticket: "X-checkout",
    state: "warn",
    word: "Waiting on you",
    detail: "Gate ship: Ship this change?",
    place: { text: "review" },
    start: {
      kind: "automation",
      name: "issues",
      more: "#7",
      detail: "Started by the poll trigger issues for 7",
    },
    of: "storefront",
    at: "2026-01-15T10:30:00.000Z",
    action: "Review gate",
  },
  {
    id: "2",
    to: TASKS,
    text: "gift-message",
    ticket: "X-gift",
    state: "held",
    word: "Held",
    detail: "the factory's files changed since it started",
    place: { text: "spec" },
    start: {
      kind: "person",
      name: "sam",
      more: "CLI",
      detail: "Started by sam in a terminal",
    },
    of: "storefront",
    at: "2026-01-14T07:42:00.000Z",
    action: "Review change",
  },
  {
    id: "3",
    to: TASKS,
    text: "search-index",
    state: "fail",
    word: "Failed at unit-tests",
    detail: "the check unit-tests failed",
    of: "docs-site",
    at: null,
    action: "Retry",
  },
];

const listOf =
  (rows: readonly LinkRow[], narrow = false) =>
  (surface: string) => (
    <LinkList
      label={`Tasks on ${surface}`}
      rows={rows}
      now={NOW}
      empty="Nothing waiting on you"
      narrow={narrow}
    />
  );

const many = Array.from({ length: 5 }, (_, at) =>
  ROWS.map((row) => ({ ...row, id: `${at}-${row.id}` })),
).flat();

const long = ROWS.map(
  (row): LinkRow => ({
    ...row,
    text: UNBROKEN,
    word: LONG,
    place: { text: UNBROKEN },
    start: { kind: "automation", name: UNBROKEN, more: LONG, detail: LONG },
    of: UNBROKEN,
  }),
);

const titles = TITLES.flatMap((title, at) =>
  ROWS.slice(2).map((row) => ({ ...row, ...title, id: `title-${at}` })),
);

const pulls = ROWS.slice(0, 1).flatMap((row) => [
  ...EACH_PULL.map((pull) => ({ ...row, id: `pull-${pull.number}`, pull })),
  { ...row, id: "long", text: UNBROKEN, of: UNBROKEN, pull: LONG_PULL },
]);

/** The states that have no form of their own at the start of a row. */
const others = (["ok", "run", "merge"] as const).map(
  (state): LinkRow => ({
    id: state,
    to: TASKS,
    text: "search-index",
    state,
    word: state,
    detail: "as it is",
    of: "docs-site",
    at: null,
    action: "Open",
  }),
);

const LINK_LIST_STATES: readonly BenchState[] = [
  { name: "Rest", draw: listOf(ROWS) },
  { name: "Hover", force: "hover", draw: listOf(ROWS) },
  { name: "Focus", force: "focus", draw: listOf(ROWS) },
  { name: "Pressed", force: "pressed", draw: listOf(ROWS) },
  { name: "More than fit", draw: listOf(many) },
  { name: "Narrow", draw: listOf(ROWS, true) },
  {
    name: "A button that works",
    draw: (surface) => (
      <LinkList
        label={`Tasks with a button on ${surface}`}
        rows={ROWS}
        now={NOW}
        empty=""
        act={({ state, action }) =>
          state === "fail" ? <Button size="small">{action}</Button> : undefined
        }
      />
    ),
  },
  { name: "Empty", draw: listOf([]) },
  { name: "Long text", draw: listOf(long) },
  { name: "States without a form of their own", draw: listOf(others) },
  { name: "Titles", draw: listOf(titles) },
  { name: "Titles, narrow", draw: listOf(titles, true) },
  { name: "Pull requests", draw: listOf(pulls) },
  { name: "Pull requests, narrow", draw: listOf(pulls, true) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "link-list", title: "LinkList", order: 300, states: LINK_LIST_STATES },
];
