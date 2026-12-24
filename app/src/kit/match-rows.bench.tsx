import type { BenchState, BenchSection } from "../workbench/bench.tsx";
import { type MatchItem, MatchRows } from "./match-rows.tsx";
import { LONG, UNBROKEN } from "./samples.ts";

const NOW = "2026-01-15T12:00:00.000Z";

const item = (
  text: string,
  percent: number,
  at: string,
  other: Partial<MatchItem> = {},
): MatchItem => ({
  id: text,
  to: { kind: "inside", path: "/workbench" },
  text,
  title: `${text} · t-1`,
  code: "7c03e9a",
  on: "main",
  percent,
  of: "storefront",
  at,
  ...other,
});

const ONE = item("search-index", 98, "2026-01-12T12:00:00.000Z");
const SEVERAL = [
  ONE,
  item("gift-message", 96, "2026-01-11T12:00:00.000Z"),
  item("cart-memory", 61, "2026-01-14T12:00:00.000Z"),
];
const LONG_ONES = [
  item(UNBROKEN, 98, "2026-01-12T12:00:00.000Z", {
    on: UNBROKEN,
    of: LONG,
  }),
];

const drawn = (
  items: readonly MatchItem[],
  title: string,
  narrow = false,
): BenchState["draw"] =>
  function Drawn() {
    return <MatchRows items={items} title={title} now={NOW} narrow={narrow} />;
  };

export const SECTIONS: readonly BenchSection[] = [
  {
    id: "match-rows",
    title: "Look finished, in a list",
    states: [
      { name: "one", draw: drawn([ONE], "1 looks finished") },
      { name: "several", draw: drawn(SEVERAL, "3 tasks look finished") },
      { name: "one, narrow", draw: drawn([ONE], "1 looks finished", true) },
      {
        name: "several, narrow",
        draw: drawn(SEVERAL, "3 look finished, narrow", true),
      },
      { name: "long text", draw: drawn(LONG_ONES, "Long text") },
    ],
  },
];
