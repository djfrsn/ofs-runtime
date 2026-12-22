/** What a chart is given, and the same as words and as the rows of a table. */
import { numberText } from "./format.ts";
import { rangeText } from "./series.ts";
import type { Column, TableRow } from "./table-order.ts";
import type { Value } from "./value.tsx";

interface Series {
  readonly label: string;
  /** One for each category; `null` where nothing was recorded, which is drawn as a gap. */
  readonly values: readonly (number | null)[];
}

/** One bar of a distribution: how many values are from `from` up to `to`. */
interface Bin {
  readonly from: number;
  readonly to: number;
  readonly count: number;
}

export type ChartData =
  | {
      readonly kind: "bars" | "stacked" | "line";
      readonly categories: readonly string[];
      readonly series: readonly Series[];
    }
  | {
      readonly kind: "distribution";
      /** What is counted: `Tasks`. */
      readonly counted: string;
      readonly bins: readonly Bin[];
    };

/** One category with the value of each series, as Recharts reads it. */
interface Point {
  readonly category: string;
  readonly values: readonly (number | null)[];
}

export interface Plot {
  readonly labels: readonly string[];
  readonly points: readonly Point[];
}

export function plotOf(data: ChartData): Plot {
  if (data.kind === "distribution")
    return {
      labels: [data.counted],
      points: data.bins.map(({ from, to, count }) => ({
        category: `${numberText(from)} to ${numberText(to)}`,
        values: [count],
      })),
    };
  return {
    labels: data.series.map(({ label }) => label),
    points: data.categories.map((category, index) => ({
      category,
      values: data.series.map(({ values }) => values[index] ?? null),
    })),
  };
}

/** The chart in a sentence for each series. */
export function summaryOf(plot: Plot, unit?: string): string {
  return plot.labels
    .map((label, index) => {
      const values = plot.points.map((point) => point.values[index] ?? null);
      return `${label}: ${rangeText(values, unit)}.`;
    })
    .join(" ");
}

export const columnsOf = (plot: Plot, axis: string): readonly Column[] => [
  { id: "category", label: axis, type: "text" },
  ...plot.labels.map((label, index) => ({
    id: String(index),
    label,
    type: "number" as const,
  })),
];

const numberCell = (value: number | null, unit?: string): Value =>
  unit === undefined
    ? { type: "number", value }
    : { type: "number", value, unit };

export const rowsOf = (plot: Plot, unit?: string): readonly TableRow[] =>
  plot.points.map(({ category, values }, row) => ({
    id: String(row),
    cells: {
      category: { type: "text", text: category },
      ...Object.fromEntries(
        values.map((value, index) => [index, numberCell(value, unit)]),
      ),
    },
  }));
