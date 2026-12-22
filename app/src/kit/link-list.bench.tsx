import type { BenchState } from "../workbench/bench.tsx";
import { LinkList, type LinkRow } from "./link-list.tsx";
import { LONG, TASKS, UNBROKEN } from "./samples.ts";

const NOW = "2026-01-15T10:42:00.000Z";

const ROWS: readonly LinkRow[] = [
  {
    id: "1",
    to: TASKS,
    text: "X-checkout · checkout-limits",
    state: "warn",
    word: "Waiting on you",
    detail: "Gate ship: Ship this change?",
    place: "review",
    of: "storefront",
    at: "2026-01-15T10:30:00.000Z",
    action: "Review gate",
  },
  {
    id: "2",
    to: TASKS,
    text: "X-gift · gift-message",
    state: "held",
    word: "Held",
    detail: "the factory's files changed since it started",
    of: "storefront",
    at: "2026-01-14T07:42:00.000Z",
    action: "Review change",
  },
  {
    id: "3",
    to: TASKS,
    text: "X-search · search-index",
    state: "fail",
    word: "Failed",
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
      empty="Nothing needs you."
      narrow={narrow}
    />
  );

const many = Array.from({ length: 5 }, (_, at) =>
  ROWS.map((row) => ({ ...row, id: `${at}-${row.id}` })),
).flat();

const long = ROWS.map((row) => ({
  ...row,
  text: UNBROKEN,
  word: LONG,
  place: UNBROKEN,
  of: UNBROKEN,
}));

export const LINK_LIST_STATES: readonly BenchState[] = [
  { name: "Rest", draw: listOf(ROWS) },
  { name: "Hover", force: "hover", draw: listOf(ROWS) },
  { name: "Focus", force: "focus", draw: listOf(ROWS) },
  { name: "Pressed", force: "pressed", draw: listOf(ROWS) },
  { name: "More than fit", draw: listOf(many) },
  { name: "Narrow", draw: listOf(ROWS, true) },
  { name: "Empty", draw: listOf([]) },
  { name: "Long text", draw: listOf(long) },
];
