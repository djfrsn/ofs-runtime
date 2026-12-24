import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { type LongRow, LongRows } from "./long-rows.tsx";
import { LONG, TASKS, UNBROKEN } from "./samples.ts";

const NOW = "2026-01-15T10:42:00.000Z";

const COST = { text: "$0.71", detail: "As the agents reported it" };
const MANUAL = { text: "Manual", detail: "Started by hand" };

const ROWS: readonly LongRow[] = [
  {
    id: "1",
    to: TASKS,
    text: "checkout-limits",
    title: "checkout-limits · X-checkout · t-1",
    mark: "waiting",
    state: "Waiting on you",
    pill: { state: "warn", word: "Waiting on you", detail: "A gate is open" },
    place: "scoping",
    start: MANUAL,
    cost: { text: "≥ $0.38", detail: "A lower bound" },
    at: "2026-01-15T10:30:00.000Z",
  },
  {
    id: "2",
    to: TASKS,
    text: "gift-message",
    mark: "held",
    state: "Held",
    pill: { state: "held", word: "Held", detail: "The factory changed" },
    place: "spec",
    start: MANUAL,
    cost: COST,
    at: "2026-01-15T10:08:00.000Z",
  },
  {
    id: "3",
    to: TASKS,
    text: "search-index",
    mark: "running",
    state: "Running",
    back: { count: 2, detail: "Visits of each stage above one" },
    place: "implement",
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
    cost: { text: "—", detail: "No agent has taken a turn" },
    at: "2026-01-15T10:38:00.000Z",
  },
  {
    id: "5",
    to: TASKS,
    text: "invoice-footer",
    mark: "done",
    state: "Complete",
    cost: COST,
    at: "2026-01-14T07:42:00.000Z",
  },
  {
    id: "6",
    to: TASKS,
    text: "image-resize",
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
    place: "4f1c2d9",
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

const listOf = (rows: readonly LongRow[]) => (surface: string) => (
  <LongRows label={`Tasks on the ${surface}`} rows={rows} now={NOW} />
);

const long = ROWS.map((row) => ({
  ...row,
  text: LONG,
  place: UNBROKEN,
  start: { text: UNBROKEN, detail: LONG },
  cost: { text: "≥ $12,345.67", detail: LONG },
}));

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
  { name: "Long text", draw: listOf(long) },
  { name: "Two thousand rows", only: "window", draw: listOf(many) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "long-rows", title: "LongRows", order: 460, states: LONG_ROWS_STATES },
];
