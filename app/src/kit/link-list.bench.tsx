import type { BenchState } from "../workbench/bench.tsx";
import { LinkList, type LinkRow } from "./link-list.tsx";
import { LONG, TASKS, UNBROKEN } from "./samples.ts";

const NOW = "2026-01-15T10:42:00.000Z";

const ROWS: readonly LinkRow[] = [
  {
    id: "1",
    to: TASKS,
    text: "X-checkout · checkout-limits",
    status: { tone: "warning", word: "Gate ship: Ship this change?" },
    of: "storefront",
    at: "2026-01-15T10:30:00.000Z",
  },
  {
    id: "2",
    to: TASKS,
    text: "X-search · search-index",
    status: { tone: "bad", word: "Failed: the check unit-tests failed" },
    of: "docs-site",
    at: "2026-01-15T07:42:00.000Z",
  },
  {
    id: "3",
    to: TASKS,
    text: "X-gift · gift-message",
    status: { tone: "good", word: "Completed" },
    of: "storefront",
    at: null,
  },
];

const listOf = (rows: readonly LinkRow[]) => (surface: string) => (
  <LinkList
    label={`Tasks on ${surface}`}
    rows={rows}
    now={NOW}
    empty="No task waits"
  />
);

const many = Array.from({ length: 5 }, (_, at) =>
  ROWS.map((row) => ({ ...row, id: `${at}-${row.id}` })),
).flat();

const long = ROWS.map((row) => ({
  ...row,
  text: UNBROKEN,
  status: { ...row.status, word: LONG },
  of: UNBROKEN,
}));

export const LINK_LIST_STATES: readonly BenchState[] = [
  { name: "Rest", draw: listOf(ROWS) },
  { name: "Hover", force: "hover", draw: listOf(ROWS) },
  { name: "Focus", force: "focus", draw: listOf(ROWS) },
  { name: "Pressed", force: "pressed", draw: listOf(ROWS) },
  { name: "More than fit", draw: listOf(many) },
  { name: "Empty", draw: listOf([]) },
  { name: "Long text", draw: listOf(long) },
];
