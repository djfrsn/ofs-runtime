/** What a view's filters leave of its tables and charts. The view holds what the reader chose. */
import type { ChartData } from "../kit/chart-data.ts";
import type { Range } from "../kit/filter.tsx";
import type { TableRow } from "../kit/table-order.ts";
import type { Value } from "../kit/value.tsx";
import type { PartOf } from "./types.ts";

/** What the reader set, by the filter's field. A field that is not there is not narrowed by. */
export interface Chosen {
  readonly choices: Readonly<Record<string, string | null>>;
  readonly ranges: Readonly<Record<string, Range>>;
}

export const NOTHING_CHOSEN: Chosen = { choices: {}, ranges: {} };
export const ANY: Range = { from: null, to: null };

type Compared = string | number | null;

/** A filter that is set: whether it keeps what has this value in its field. */
export interface Narrowing {
  readonly field: string;
  readonly keeps: (value: Compared) => boolean;
}

/** What a filter does as it is set now; `undefined` when it narrows nothing. */
export function narrowingOf(
  { field, by }: PartOf<"filter">,
  chosen: Chosen,
): Narrowing | undefined {
  if (by.kind === "choice") {
    const choice = chosen.choices[field];
    // An option may have gone since it was chosen.
    return by.options.some(({ id }) => id === choice)
      ? { field, keeps: (value) => value !== null && String(value) === choice }
      : undefined;
  }
  const { from, to } = chosen.ranges[field] ?? ANY;
  if (from === null && to === null) return undefined;
  return {
    field,
    keeps: (value) =>
      Number.isFinite(value) &&
      Number(value) >= (from ?? -Infinity) &&
      Number(value) <= (to ?? Infinity),
  };
}

function comparedOf(value: Value | undefined): Compared {
  switch (value?.type) {
    case "text":
    case "link":
      return value.text;
    case "number":
      return value.value;
    case "time":
      return value.at;
    case "status":
      return value.word;
    default:
      return null;
  }
}

/** The rows that are left. A filter of a field that the table has no column for leaves them all. */
export function rowsLeft(
  { columns, rows }: PartOf<"table">,
  narrowings: readonly Narrowing[],
): readonly TableRow[] {
  const mine = narrowings.filter(({ field }) =>
    columns.some(({ id }) => id === field),
  );
  return rows.filter(({ cells }) =>
    mine.every(({ field, keeps }) => keeps(comparedOf(cells[field]))),
  );
}

/** The chart with the categories that are left, each with its value in every series. */
export function chartLeft(
  { data }: PartOf<"chart">,
  narrowings: readonly Narrowing[],
): ChartData {
  if (data.kind === "distribution") return data;
  const { kind, categories, series, fields = {} } = data;
  const isLeft = (place: number) =>
    narrowings.every(({ field, keeps }) => {
      const values = fields[field];
      return values === undefined || keeps(values[place] ?? null);
    });
  return {
    kind,
    categories: categories.filter((_, place) => isLeft(place)),
    series: series.map(({ label, values }) => ({
      label,
      values: values.filter((_, place) => isLeft(place)),
    })),
  };
}
