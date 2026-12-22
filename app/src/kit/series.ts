import { numberText } from "./format.ts";

/** What a line of values comes to, in words: `3 to 7, last 5, 1 not recorded`. */
export function rangeText(
  values: readonly (number | null)[],
  unit?: string,
): string {
  const known = values.filter((value) => value !== null);
  const last = known.at(-1);
  if (last === undefined) return "nothing recorded";
  const missing = values.length - known.length;
  const text = (value: number) => numberText(value, unit);
  return [
    `${text(Math.min(...known))} to ${text(Math.max(...known))}`,
    `last ${text(last)}`,
    ...(missing === 0 ? [] : [`${missing} not recorded`]),
  ].join(", ");
}
