/**
 * The three controls of the Numbers view (range, scope, split) and the addresses they make:
 * `#/numbers?range=30d&factory=<id>&split=model`, the range
 * always written, the scope and the split only when they are not the default.
 */
import type {
  RangeKindView,
  SplitKindView,
} from "../../../../src/ui/server/api-types.ts";

export interface Controls {
  readonly range: RangeKindView;
  /** A factory id, or `""` for every registered factory together. */
  readonly factory: string;
  readonly split: SplitKindView;
}

export interface Choice<V extends string> {
  readonly value: V;
  readonly label: string;
}

export const RANGES: readonly Choice<RangeKindView>[] = [
  { value: "today", label: "Today" },
  { value: "7d", label: "7 days" },
  { value: "30d", label: "30 days" },
  { value: "90d", label: "90 days" },
  { value: "all", label: "All" },
];

export const SPLITS: readonly Choice<SplitKindView>[] = [
  { value: "none", label: "None" },
  { value: "worker", label: "By worker" },
  { value: "model", label: "By model" },
  { value: "adapter", label: "By adapter" },
];

/** The choice whose value is `raw`, or the fallback: an unknown value is never trusted. */
export function pick<V extends string>(
  choices: readonly Choice<V>[],
  raw: string | null,
  fallback: V,
): V {
  return choices.find((choice) => choice.value === raw)?.value ?? fallback;
}

/** The controls an address names; a value it does not know falls back to the default. */
export function readControls(query: URLSearchParams): Controls {
  return {
    range: pick(RANGES, query.get("range"), "7d"),
    factory: query.get("factory") ?? "",
    split: pick(SPLITS, query.get("split"), "none"),
  };
}

/** The query of the controls, for the address and for the API alike. */
export function controlsQuery(controls: Controls): string {
  const query = new URLSearchParams();
  query.set("range", controls.range);
  if (controls.factory !== "") query.set("factory", controls.factory);
  if (controls.split !== "none") query.set("split", controls.split);
  return query.toString();
}

/** The address of this view with these controls. */
export function numbersHref(controls: Controls): string {
  return `#/numbers?${controlsQuery(controls)}`;
}

/** The address of the task list filtered to exactly the tasks behind a number. */
export function tasksHref(ids: readonly string[]): string {
  return `#/tasks?${new URLSearchParams({ ids: ids.join(",") }).toString()}`;
}
