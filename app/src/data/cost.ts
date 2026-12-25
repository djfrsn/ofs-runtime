/** What every page says of a cost that some turns are not in: one rule, wherever the number stands. */

/** How many turns a sum leaves out: with a cost that was only estimated, and with none at all. */
interface LeftOut {
  readonly estimated: number;
  readonly notReported: number;
}

/** Whether the sum leaves a turn out: one whose cost was estimated, or not reported at all. */
export const isLowerBound = (cost: LeftOut) =>
  cost.estimated > 0 || cost.notReported > 0;

/**
 * An amount that belongs to `cost`, with `≥` before it where the sum is a lower bound. For a
 * number that falls as the cost rises (pull requests for $1,000), `bound` is `≤`.
 */
export function boundedText(
  text: string | null,
  cost: LeftOut,
  bound: "≥" | "≤" = "≥",
): string | null {
  if (text === null) return null;
  return isLowerBound(cost) ? `${bound} ${text}` : text;
}
