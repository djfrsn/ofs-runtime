import type { BenchSection, BenchState } from "../workbench/bench.tsx";
import { type TrendNumber, TrendNumbers } from "./trend-number.tsx";

const FALLING = [6.2, 5.9, 6.1, 5.4, 5.6, 5.1, 4.9, 5, 4.4, 4.3];
const RISING = [1, 2, 1, 2, 4, 3, 5, 5, 6, 7];

/** What is known of each before its number is here. */
const LABELS = [
  { id: "cost", label: "Cost per merged PR", short: "Cost per PR" },
  { id: "shipped", label: "Shipped", short: "Shipped", count: true },
  { id: "time", label: "Median time to completion", short: "Median time" },
];

const VALUES: readonly Omit<TrendNumber, "id" | "label" | "short">[] = [
  {
    value: "≥ $4.32",
    line: FALLING,
    lineWords: "from $6.20 to $4.30",
    about: "What each of the merged pull requests cost, on the average.",
  },
  {
    value: "1,204",
    line: RISING,
    lineWords: "from 1 to 7",
    about: "How many pull requests were merged.",
  },
  {
    value: "2d 14h",
    line: FALLING.map((value, at) => (at === 3 ? null : value)),
    lineWords: "from 3d to 2d 4h",
    about: "Half of the tasks took less.",
  },
];

const NOTHING = ["none merged", "not available", "none completed"];

/** The numbers, each with what is given for its place. */
const withValues = (
  of: (at: number) => Omit<TrendNumber, "id" | "label" | "short"> | undefined,
): readonly TrendNumber[] =>
  LABELS.flatMap((label, at) => {
    const value = of(at);
    return value === undefined ? [] : { ...label, ...value };
  });

const NUMBERS = withValues((at) => VALUES[at]);
const NOT_YET = withValues(() => ({ value: undefined, about: "Loading" }));
const NONE = withValues((at) => ({
  value: NOTHING[at],
  none: true,
  about: "Why there is no number.",
}));

const LONG = withValues((at) => ({
  value: ["≥ $12,345", "1,204", "12d 14h"][at],
  line: RISING,
  lineWords: "up",
  about: "A number as long as they come.",
}));

const drawn =
  (look: "bar" | "slim" | "line", numbers: readonly TrendNumber[]) => () => (
    <TrendNumbers
      label="The last 30 days"
      look={look}
      range="30d"
      numbers={numbers}
    />
  );

const STATES: readonly BenchState[] = [
  { name: "In a bar", draw: drawn("bar", NUMBERS) },
  { name: "In a bar, hover", force: "hover", draw: drawn("bar", NUMBERS) },
  { name: "In a bar, focus", force: "focus", draw: drawn("bar", NUMBERS) },
  { name: "In a bar, loading", draw: drawn("bar", NOT_YET) },
  { name: "In a bar, no number", draw: drawn("bar", NONE) },
  { name: "In a slim bar", draw: drawn("slim", NUMBERS) },
  { name: "In a slim bar, loading", draw: drawn("slim", NOT_YET) },
  { name: "In a slim bar, no number", draw: drawn("slim", NONE) },
  { name: "In a slim bar, long numbers", draw: drawn("slim", LONG) },
  { name: "In a line", draw: drawn("line", NUMBERS) },
  { name: "In a line, focus", force: "focus", draw: drawn("line", NUMBERS) },
  { name: "In a line, loading", draw: drawn("line", NOT_YET) },
  { name: "In a line, no number", draw: drawn("line", NONE) },
];

export const SECTIONS: readonly BenchSection[] = [
  { id: "trend-number", title: "TrendNumbers", order: 311, states: STATES },
];
