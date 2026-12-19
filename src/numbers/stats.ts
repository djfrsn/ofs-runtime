/**
 * The two summaries the numbers use over a list of values. Both are pure and say nothing when the
 * list is empty: an empty list has no middle and no percentile, so they answer `null`, never 0.
 */

/** The middle value of a list; the mean of the two middle ones when their number is even. */
export function median(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].toSorted((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  const upper = sorted[half];
  // Never: the list is not empty, so its middle exists.
  if (upper === undefined) return null;
  if (sorted.length % 2 === 1) return upper;
  const lower = sorted[half - 1];
  // Never: an even, non-empty list has a value below its middle.
  if (lower === undefined) return null;
  return (lower + upper) / 2;
}

/**
 * The nearest-rank percentile: the value at position `ceil(p × n)` of the sorted list (1-based),
 * so the 90th percentile of ten values is the ninth of them. `p` is a fraction between 0 and 1.
 */
export function percentile(
  values: readonly number[],
  p: number,
): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].toSorted((a, b) => a - b);
  const rank = Math.min(
    sorted.length,
    Math.max(1, Math.ceil(p * sorted.length)),
  );
  // `rank` is between 1 and the length, so the value exists: `null` is never returned here.
  return sorted[rank - 1] ?? null;
}
