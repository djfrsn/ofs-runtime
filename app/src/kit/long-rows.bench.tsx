import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { type LongRow, LongRows } from "./long-rows.tsx";
import { EACH_PULL, LONG_PULL } from "./pull-samples.ts";
import { LONG, TASKS, TITLES, UNBROKEN } from "./samples.ts";

const NOW = "2026-01-15T10:42:00.000Z";

const COST = "$0.71";
const MANUAL = { text: "Manual", detail: "Started by hand" };

const ROWS: readonly LongRow[] = [
  {
    id: "1",
    to: TASKS,
    text: "checkout-limits",
    ticket: "X-checkout",
    tip: () => ({
      state: "Waiting on you",
      when: "for 12m",
      why: "For an answer to its open gate",
      facts: [
        { name: "Stage", text: "scoping" },
        {
          name: "Cost so far",
          text: "≥ $0.38",
          detail: "A lower bound: 2 turns reported no cost",
        },
      ],
    }),
    mark: "waiting",
    state: "Waiting on you",
    pill: { state: "warn", word: "Waiting on you", detail: "A gate is open" },
    place: { text: "scoping" },
    start: MANUAL,
    cost: "≥ $0.38",
    at: "2026-01-15T10:30:00.000Z",
  },
  {
    id: "2",
    to: TASKS,
    text: "gift-message",
    mark: "held",
    state: "Held",
    pill: { state: "held", word: "Held", detail: "The factory changed" },
    place: { text: "spec" },
    start: MANUAL,
    cost: COST,
    at: "2026-01-15T10:08:00.000Z",
  },
  {
    id: "3",
    to: TASKS,
    text: "search-index",
    tip: () => ({
      state: "Running",
      when: "for 18m",
      facts: [
        { name: "Stage", text: "implement" },
        { name: "Sent back", text: "2 times" },
        { name: "Cost so far", text: "$0.71" },
      ],
    }),
    mark: "running",
    state: "Running",
    back: 2,
    guarantees: { end: "broken", text: "Guarantee broke" },
    place: { text: "implement" },
    start: { text: "issues", detail: "Started by the poll trigger issues" },
    cost: COST,
    at: "2026-01-15T08:42:00.000Z",
  },
  {
    id: "4",
    to: TASKS,
    text: "stock-alerts",
    mark: "queued",
    state: "Queued",
    pill: { state: "none", word: "Queued", detail: "It waits for a slot" },
    start: MANUAL,
    cost: "—",
    at: "2026-01-15T10:38:00.000Z",
  },
  {
    id: "5",
    to: TASKS,
    text: "invoice-footer",
    tip: () => ({
      state: "Complete",
      when: "yesterday",
      why: "The factory finished it",
      facts: [{ name: "Cost", text: "$0.71" }],
    }),
    mark: "done",
    state: "Complete",
    guarantees: { end: "kept", text: "6 kept" },
    cost: COST,
    at: "2026-01-14T07:42:00.000Z",
  },
  {
    id: "6",
    to: TASKS,
    text: "image-resize",
    tip: () => ({
      state: "Failed",
      when: "5d ago",
      why: "the check unit-tests failed 3 times: 2 tests of the resizer are red",
      facts: [{ name: "Cost", text: "$0.71" }],
    }),
    mark: "failed",
    state: "Failed",
    pill: {
      state: "fail",
      word: "Failed at security-check",
      detail: "the check unit-tests failed",
    },
    cost: COST,
    at: "2026-01-10T07:42:00.000Z",
  },
  {
    id: "7",
    to: TASKS,
    text: "coupon-codes",
    mark: "failed",
    state: "Failed, resolved",
    stepIns: 1,
    pill: { state: "ok", word: "Resolved", detail: "Finished by hand" },
    place: { text: "4f1c2d9" },
    cost: COST,
    at: "2026-01-09T07:42:00.000Z",
  },
  {
    id: "8",
    to: TASKS,
    text: "wishlist",
    mark: "ended",
    state: "Cancelled",
    pill: { state: "none", word: "Cancelled", detail: "A person cancelled it" },
    cost: COST,
    at: null,
  },
];

const listOf =
  (rows: readonly LongRow[], open?: string) => (surface: string) => (
    <LongRows
      label={`Tasks on the ${surface}`}
      rows={rows}
      now={NOW}
      open={open}
    />
  );

/** The row alone, under room for what it says of itself. */
const pointedAt = (id: string, rows: readonly LongRow[] = ROWS) => {
  const list = listOf(
    rows.filter((row) => row.id === id),
    id,
  );
  return (surface: string) => <div className="bench-room">{list(surface)}</div>;
};

const long = ROWS.map((row) => ({
  ...row,
  text: LONG,
  place: { text: UNBROKEN },
  start: { text: UNBROKEN, detail: LONG },
  cost: "≥ $12,345.67",
}));

const titles = TITLES.flatMap((title, at) =>
  ROWS.slice(1, 2).map((row) => ({ ...row, ...title, id: `title-${at}` })),
);

/** One of each state, and a row that has none between them. */
const pulls = [
  ...ROWS.map((row, at) => ({ ...row, pull: EACH_PULL[at] })),
  ...long.slice(0, 1).map((row) => ({ ...row, id: "long", pull: LONG_PULL })),
];

const many = Array.from({ length: 250 }, (_, round) =>
  ROWS.map((row, at) => ({
    ...row,
    id: `${round}-${at}`,
    text: `task-${round * ROWS.length + at + 1}`,
  })),
).flat();

const LONG_ROWS_STATES: readonly BenchState[] = [
  { name: "Rest", draw: listOf(ROWS) },
  { name: "Hover", force: "hover", draw: listOf(ROWS.slice(0, 3)) },
  { name: "Focus", force: "focus", draw: listOf(ROWS.slice(0, 3)) },
  { name: "Pressed", force: "pressed", draw: listOf(ROWS.slice(0, 3)) },
  { name: "Titles", draw: listOf(titles) },
  { name: "Long text", draw: listOf(long) },
  { name: "Pointed at, waiting", draw: pointedAt("1") },
  { name: "Pointed at, running", draw: pointedAt("3") },
  { name: "Pointed at, complete", draw: pointedAt("5") },
  { name: "Pointed at, failed", draw: pointedAt("6") },
  { name: "Pointed at, its name cut", draw: pointedAt("1", long) },
  { name: "Pointed at, no title yet", draw: pointedAt("title-3", titles) },
  { name: "Pull requests", draw: listOf(pulls) },
  { name: "Two thousand rows", only: "window", draw: listOf(many) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "long-rows", title: "LongRows", order: 460, states: LONG_ROWS_STATES },
];
