/** The order of a table's rows by one column. */
import type { Size } from "./layout.tsx";
import type { Place } from "./place.ts";
import type { Titled } from "./title.tsx";
import { type Value, wordsOf } from "./value.tsx";

export interface Column {
  readonly id: string;
  readonly label: string;
  /** The type of the column's values: numbers stand right, and a trend is not sorted by. */
  readonly type: Value["type"];
  /** `fill` without it. The columns do not move when the rows change. */
  readonly size?: Size;
}

export interface TableRow {
  readonly id: string;
  /** By the column's id. A cell that is not there is drawn as not recorded. */
  readonly cells: Readonly<Record<string, Value>>;
  /** What the row's task is called: the cell that carries the link shows this, not its value. */
  readonly of?: Titled;
  /** Makes the row a link: its first cell that is not a link itself carries it. */
  readonly to?: Place;
}

export interface Sort {
  readonly column: string;
  readonly direction: "ascending" | "descending";
}

/** What a press on a column's header gives: ascending, descending, then the order as given. */
export function nextSort(now: Sort | null, column: string): Sort | null {
  if (now?.column !== column) return { column, direction: "ascending" };
  return now.direction === "ascending"
    ? { column, direction: "descending" }
    : null;
}

const WORDS = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

/** The number a value is ordered by; `undefined` for one ordered by its words. */
function amountOf(value: Value): number | undefined {
  if (value.type === "number") return value.value ?? undefined;
  if (value.type !== "time" || value.at === null) return undefined;
  const time = Date.parse(value.at);
  return Number.isNaN(time) ? undefined : time;
}

function compare(a: Value, b: Value): number {
  const [left, right] = [amountOf(a), amountOf(b)];
  if (left !== undefined && right !== undefined) return left - right;
  return WORDS.compare(wordsOf(a), wordsOf(b));
}

const isMissing = (value: Value | undefined) =>
  value === undefined || wordsOf(value) === "";

/** The rows by `sort`. A row without the value is last in both directions. */
export function sorted(
  rows: readonly TableRow[],
  sort: Sort | null,
): readonly TableRow[] {
  if (sort === null) return rows;
  const turn = sort.direction === "ascending" ? 1 : -1;
  return rows.toSorted((left, right) => {
    const [a, b] = [left.cells[sort.column], right.cells[sort.column]];
    if (a === undefined || b === undefined || isMissing(a) || isMissing(b))
      return Number(isMissing(a)) - Number(isMissing(b));
    return turn * compare(a, b);
  });
}
