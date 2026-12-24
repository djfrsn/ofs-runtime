/** How the tab of a plugin's measures writes a number of its unit, on a chart, in a table and in a sentence. */
import { agoText } from "../../kit/format.ts";
import type { PluginMeasureData, PluginMeasuresData } from "./plugin-reads.ts";
import { several } from "./spend-words.ts";
import { written } from "./words.ts";

/** What the values of a chart or of a column are written in: one unit for all of them. */
interface Scale {
  readonly unit?: string;
  readonly of: (value: number | null) => number | null;
}

const by = (size: number) => (value: number | null) =>
  value === null ? null : value / size;

/** Lengths of time, the longest first: a scale is in the longest one that its largest value has. */
const LENGTHS = [
  { size: 86_400_000, unit: "d" },
  { size: 3_600_000, unit: "h" },
  { size: 60_000, unit: "min" },
] as const;

export function scaleOf(
  unit: PluginMeasureData["unit"],
  values: readonly (number | null)[],
): Scale {
  if (unit === "count") return { of: by(1) };
  if (unit === "money") return { unit: "USD", of: by(1) };
  if (unit === "share")
    return {
      unit: "%",
      of: (value) => (value === null ? null : Math.round(value * 100)),
    };
  const most = Math.max(0, ...values.map((value) => value ?? 0));
  const length = LENGTHS.find(({ size }) => most >= size);
  return length === undefined
    ? { unit: "s", of: by(1000) }
    : { unit: length.unit, of: by(length.size) };
}

const tasksText = (count: number) =>
  `${several(count)} ${count === 1 ? "task" : "tasks"}`;

/** How many tasks a number is made of, and how many had no value and are not in it. */
export const madeOf = (made: {
  readonly counted: number;
  readonly without: number;
}): string =>
  made.without === 0
    ? tasksText(made.counted)
    : `${tasksText(made.counted)} · ${several(made.without)} had no value`;

/** What the values of the tasks come to, under the list of them. */
export function comesTo(
  { unit, aggregate }: Pick<PluginMeasureData, "unit" | "aggregate">,
  made: {
    readonly value: number | null;
    readonly counted: number;
    readonly without: number;
  },
): string {
  const text = written(unit, made.value);
  const left =
    made.without === 0
      ? ""
      : ` ${tasksText(made.without)} without a value ${made.without === 1 ? "is" : "are"} left out.`;
  if (text === null) return `No task has a value.${left}`;
  if (aggregate === "median")
    return `The median of the values is ${text}.${left}`;
  if (aggregate === "sum") return `The values add up to ${text}.${left}`;
  const yes = Math.round((made.value ?? 0) * made.counted);
  return `Yes for ${several(yes)} of ${tasksText(made.counted)}: ${text}.${left}`;
}

/** From whom the numbers are and how old: always on the tab, and longer when the plugin fails. */
export function sourceText({
  plugin,
  state,
  at,
  now,
}: Pick<PluginMeasuresData, "plugin" | "state" | "at" | "now">): string {
  const ago = at === undefined ? undefined : agoText(at, now);
  const when =
    ago === undefined
      ? "It has not answered yet"
      : ago === "now"
        ? "It last answered just now"
        : `It last answered ${ago === "yesterday" ? ago : `${ago} ago`}`;
  const failing =
    state === "stale"
      ? ` It does not answer now, so tasks since then may be missing. See: ofs plugin doctor ${plugin.id}`
      : "";
  return `The values come from the plugin ${plugin.name}. ${when}.${failing}`;
}
