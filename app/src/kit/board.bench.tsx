import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { Board, type BoardColumn } from "./board.tsx";
import type { LongRow } from "./long-rows.tsx";
import { EACH_PULL, LONG_PULL } from "./pull-samples.ts";
import { LONG, TASKS, UNBROKEN } from "./samples.ts";

const NOW = "2026-01-15T10:42:00.000Z";

const card = (
  id: string,
  text: string,
  other: Partial<LongRow> = {},
): LongRow => ({
  id,
  to: TASKS,
  text,
  mark: "running",
  state: "Running",
  start: {
    kind: "automation",
    name: "issues",
    more: "#7",
    detail: "Started by issues · Poll",
  },
  cost: "$0.71",
  at: "2026-01-15T10:24:00.000Z",
  ...other,
});

const WAITS = card("1", "checkout-limits", {
  mark: "waiting",
  state: "Waiting on you",
  pill: { state: "warn", word: "Waiting on you", detail: "A gate is open" },
});

const COLUMNS: readonly BoardColumn[] = [
  { id: "a", name: "Scoping", note: "gate", cards: [WAITS] },
  { id: "b", name: "Spec", cards: [] },
  {
    id: "c",
    name: "Implement",
    cards: [
      card("2", "search-index"),
      card("3", "Export the orders of one month as a spreadsheet", { back: 2 }),
      card("4", "gift-message", {
        mark: "held",
        state: "Held",
        pill: { state: "held", word: "Held", detail: "No agent is named" },
      }),
    ],
  },
  {
    id: "d",
    name: "Finished",
    cards: [
      card("5", "invoice-footer", { mark: "done", state: "Complete" }),
      card("6", "image-resize", {
        mark: "failed",
        state: "Failed",
        pill: { state: "fail", word: "Failed at review", detail: "Its checks" },
      }),
    ],
  },
];

/** A state of the board. Two regions of one page are told apart by their names. */
const state = (
  name: string,
  columns: readonly BoardColumn[],
  force?: BenchState["force"],
): BenchState => ({
  name,
  ...(force !== undefined && { force }),
  draw: (surface) => (
    <Board
      label={`${name}, on the ${surface}`}
      about="Tasks by the stage they are in."
      columns={columns}
      now={NOW}
    />
  ),
});

const MORE = { count: 212, text: "All 212 in the list", to: TASKS };

const BOARD_STATES: readonly BenchState[] = [
  state("columns and strips, rest", COLUMNS),
  state("columns and strips, hover", COLUMNS, "hover"),
  state("columns and strips, focus-visible", COLUMNS, "focus"),
  state("columns and strips, pressed", COLUMNS, "pressed"),
  state(
    "every column empty",
    COLUMNS.map((column) => ({ ...column, cards: [] })),
  ),
  state("a link to the rest", [
    { id: "d", name: "Finished", cards: [WAITS], more: MORE },
  ]),
  state("long text", [
    {
      id: "a",
      name: UNBROKEN,
      note: LONG,
      cards: [
        card("1", LONG, {
          back: 12_345,
          start: { kind: "automation", name: LONG, more: LONG, detail: LONG },
        }),
        card("2", UNBROKEN, {
          pill: { state: "fail", word: UNBROKEN, detail: LONG },
        }),
      ],
    },
    { id: "b", name: UNBROKEN, cards: [] },
  ]),
  state("a long wait", [
    {
      id: "a",
      name: "Implement",
      cards: ["Waiting", "Waiting for next attempt"].map((word) =>
        card(word, "price-rounding", {
          mark: "queued",
          state: word,
          pill: {
            state: "none",
            word,
            when: "Tries again 14:30",
            detail: "The forge did not answer",
          },
        }),
      ),
    },
  ]),
  state("pull requests", [
    {
      id: "a",
      name: "Implement",
      cards: EACH_PULL.slice(0, 4).map((pull) =>
        card(`${pull.number}`, "checkout-limits", { pull }),
      ),
    },
    {
      id: "b",
      name: "Finished",
      cards: [
        ...EACH_PULL.slice(4).map((pull) =>
          card(`${pull.number}`, "checkout-limits", { pull }),
        ),
        card("long", LONG, { pull: LONG_PULL }),
      ],
    },
  ]),
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "board", title: "Board", states: BOARD_STATES },
];
