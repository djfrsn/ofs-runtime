/** What every page says of a cost that some turns are not in: one rule, wherever the number stands. */

/** How many turns a sum leaves out: with a cost that was only estimated, and with none at all. */
interface LeftOut {
  readonly estimated: number;
  readonly notReported: number;
}

/** Whether the sum leaves a turn out: one whose cost was estimated, or not reported at all. */
export const isLowerBound = (cost: LeftOut) =>
  cost.estimated > 0 || cost.notReported > 0;

/** What the tooltip of a number with `≥` adds to what the number is. */
export const COST_MAY_BE_HIGHER =
  "Some turns reported no cost, so the real cost may be higher.";

/** What a cost is, for its tooltip; `value` is null where no cost is shown. */
export const aboutCost = (
  text: string,
  value: number | null,
  cost: LeftOut,
): string =>
  value !== null && isLowerBound(cost) ? `${text} ${COST_MAY_BE_HIGHER}` : text;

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
