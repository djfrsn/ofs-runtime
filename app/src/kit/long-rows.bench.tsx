import { type BenchState, type BenchSection } from "../workbench/bench.tsx";
import { type LongRow, LongRows } from "./long-rows.tsx";
import { EACH_PULL, LONG_PULL } from "./pull-samples.ts";
import { NowCard, type NowWords } from "./now.tsx";
import { LONG, TASKS, TITLES, UNBROKEN } from "./samples.ts";
import type { ShownStart } from "./start-mark.tsx";

const NOW = "2026-01-15T10:42:00.000Z";

const COST = "$0.71";
const MANUAL: ShownStart = {
  kind: "person",
  name: "sam",
  more: "CLI",
  detail: "Started by sam · Terminal",
};

const ROWS: readonly LongRow[] = [
  {
    id: "1",
    to: TASKS,
    text: "checkout-limits",
    ticket: "X-checkout",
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
    pill: { state: "held", word: "Held", detail: "No agent is named" },
    place: { text: "spec" },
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
    back: 2,
    guarantees: { end: "broken", text: "Guarantee broke" },
    place: { text: "implement" },
    start: {
      kind: "automation",
      name: "issues",
      more: "#7",
      detail: "Started by issues · Poll",
    },
    cost: COST,
    at: "2026-01-15T08:42:00.000Z",
  },
  {
    id: "4",
    to: TASKS,
    text: "stock-alerts",
    mark: "queued",
    state: "Queued",
    pill: {
      state: "none",
      word: "Queued",
      detail: "Waiting for a runner slot",
    },
    start: MANUAL,
    cost: "—",
    at: "2026-01-15T10:38:00.000Z",
  },
  {
    id: "5",
    to: TASKS,
    text: "invoice-footer",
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

/** What the rows that are shown pointed at say. */
const SAID: ReadonlyMap<string, NowWords> = new Map<string, NowWords>([
  [
    "1",
    {
      tone: "you",
      icon: "you",
      state: "Waiting on you",
      time: "12m",
      now: "Is this the right scope for the change?",
    },
  ],
  [
    "3",
    {
      tone: "run",
      icon: "agent",
      state: "Agent working",
      time: "18m",
      now: "Running tests · 8s ago",
      who: { text: "Implementer · Opus 5.6", adapter: "claude-code" },
    },
  ],
  [
    "5",
    {
      tone: "ok",
      icon: "done",
      state: "Completed",
      time: "yesterday",
      now: "Merged into main",
    },
  ],
  [
    "6",
    {
      tone: "fail",
      icon: "failed",
      state: "Failed",
      time: "5d ago",
      now: "unit-tests · 3/3 attempts",
    },
  ],
]);

const says = (id: string) => {
  const words = SAID.get(id);
  return words && <NowCard words={words} />;
};

const listOf =
  (rows: readonly LongRow[], open?: string) => (surface: string) => (
    <LongRows
      label={`Tasks on the ${surface}`}
      rows={rows}
      now={NOW}
      says={says}
      open={open}
    />
  );

/** The row alone, under room for what it says of itself. */
const pointedAt = (id: string) => {
  const list = listOf(
    ROWS.filter((row) => row.id === id),
    id,
  );
  return (surface: string) => <div className="bench-room">{list(surface)}</div>;
};

const long = ROWS.map(
  (row): LongRow => ({
    ...row,
    text: LONG,
    place: { text: UNBROKEN },
    start: { kind: "automation", name: UNBROKEN, more: LONG, detail: LONG },
    cost: "≥ $12,345.67",
  }),
);

const titles = TITLES.flatMap((title, at) =>
  ROWS.slice(1, 2).map((row) => ({ ...row, ...title, id: `title-${at}` })),
);

/** One of each state, and a row that has none between them. */
const pulls = [
  ...ROWS.map((row, at) => ({ ...row, pull: EACH_PULL[at] })),
  ...long.slice(0, 1).map((row) => ({ ...row, id: "long", pull: LONG_PULL })),
];

/** All that a row can say at once, beside the time it goes on: the least of it is cut first. */
const crowded = ROWS.slice(2, 3).map(
  ({ guarantees: _none, ...row }): LongRow => ({
    ...row,
    text: "Keep the index of the archive in step with the orders of the day",
    ticket: "X-archive-index",
    mark: "queued",
    state: "Waiting for next attempt",
    stepIns: 12,
    pill: {
      state: "none",
      word: "Waiting for next attempt",
      when: "Tries again 14:30",
      detail: "The forge did not answer",
    },
    place: { text: "Wait for review" },
    pull: EACH_PULL[0],
    cost: "≥ $16.20",
  }),
);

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
  { name: "Pull requests", draw: listOf(pulls) },
  { name: "Crowded, with a retry time", draw: listOf(crowded) },
  { name: "Two thousand rows", only: "window", draw: listOf(many) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "long-rows", title: "LongRows", order: 460, states: LONG_ROWS_STATES },
];
