import type { BenchState, Surface } from "../workbench/bench.tsx";
import type { DataState } from "./data-state.tsx";
import { ELSEWHERE, LONG, UNBROKEN } from "./samples.ts";
import type { Column, TableRow } from "./table-order.ts";
import { Table } from "./table.tsx";

const COLUMNS: readonly Column[] = [
  { id: "name", label: "Task", type: "text" },
  { id: "state", label: "State", type: "status", size: "medium" },
  { id: "cost", label: "Cost", type: "number", size: "medium" },
  { id: "started", label: "Started", type: "time", size: "medium" },
  { id: "pull", label: "Pull request", type: "link", size: "medium" },
  { id: "trend", label: "Turns", type: "sparkline", size: "small" },
];

const STATES = [
  { type: "status", tone: "pending", word: "running", live: true },
  { type: "status", tone: "good", word: "succeeded" },
  { type: "status", tone: "bad", word: "failed" },
  { type: "status", tone: "warning", word: "waiting for you" },
  { type: "status", tone: "neutral", word: "queued" },
] as const;

const rowOf = (n: number): TableRow => ({
  id: `t-${n}`,
  to: { kind: "inside", path: `/tasks/t-${n}` },
  cells: {
    name: { type: "text", text: `X-task-${n}` },
    state: STATES[n % STATES.length] ?? STATES[0],
    cost: { type: "number", value: (n * 37) % 101, unit: "USD" },
    started: {
      type: "time",
      at: `2026-12-${String(10 + n).padStart(2, "0")}T14:05:09Z`,
    },
    pull: { type: "link", text: `#${n}`, to: ELSEWHERE },
    trend: { type: "sparkline", values: [n, 4, null, 7, n + 2] },
  },
});

const ROWS = Array.from({ length: 12 }, (_, index) => rowOf(index + 1));

const paged = (name: string) => (surface: Surface) => (
  <Table
    label={`Tasks, ${name}, ${surface}`}
    columns={COLUMNS}
    rows={ROWS}
    pageSize={5}
  />
);

const without = (name: string, state?: DataState) => (surface: Surface) => (
  <Table
    label={`Tasks, ${name}, ${surface}`}
    columns={COLUMNS}
    rows={[]}
    pageSize={5}
    empty="No task was started in these 7 days"
    {...(state && { state })}
  />
);

const EDGES: readonly TableRow[] = [
  {
    id: "long",
    cells: {
      name: { type: "text", text: LONG },
      state: { type: "status", tone: "warning", word: LONG },
      cost: { type: "number", value: 1234567890.12, unit: "USD" },
      pull: { type: "link", text: UNBROKEN, to: ELSEWHERE },
    },
  },
];

const BARE: readonly TableRow[] = [
  {
    id: "bare",
    cells: {
      name: { type: "text", text: "" },
      state: { type: "status", tone: "bad", word: "" },
      cost: { type: "number", value: null },
    },
  },
];

export const TABLE_STATES: readonly BenchState[] = [
  { name: "Rest", draw: paged("rest") },
  { name: "Hover", force: "hover", draw: paged("hover") },
  { name: "Focus", force: "focus", draw: paged("focus") },
  { name: "Pressed", force: "pressed", draw: paged("pressed") },
  {
    name: "Sorted",
    draw: (surface) => (
      <Table
        label={`Tasks, sorted, ${surface}`}
        columns={COLUMNS}
        rows={ROWS.slice(0, 5)}
        firstSort={{ column: "cost", direction: "descending" }}
      />
    ),
  },
  {
    name: "Steady, one row",
    draw: (surface) => (
      <Table
        label={`Tasks, steady, ${surface}`}
        columns={COLUMNS}
        rows={ROWS.slice(0, 1)}
        pageSize={5}
        steady
      />
    ),
  },
  { name: "Loading", draw: without("loading", { kind: "loading" }) },
  { name: "Empty", draw: without("empty") },
  {
    name: "Error",
    draw: without("error", {
      kind: "error",
      message: "The store could not be read. Reload the page.",
    }),
  },
  {
    name: "Long text",
    draw: (surface) => (
      <Table
        label={`Tasks, long text, ${surface}`}
        columns={COLUMNS}
        rows={EDGES}
      />
    ),
  },
  {
    name: "Long text in full",
    draw: (surface) => (
      <Table
        label={`Tasks, long text in full, ${surface}`}
        columns={COLUMNS}
        rows={EDGES}
        firstWhole
      />
    ),
  },
  {
    name: "No text",
    draw: (surface) => (
      <Table
        label={`Tasks, no text, ${surface}`}
        columns={COLUMNS}
        rows={BARE}
      />
    ),
  },
];
