/** Why a reviewer was chosen, in a few words, for `ofs show` and `ofs log`. */
import type { PayloadMap, ReviewerReason } from "../exec/events.js";

const WHY = {
  own: "reviewed this task before",
  turn: "its turn",
  "most-independent": "the most independent",
} satisfies Record<ReviewerReason, string>;

/** Undefined where there was nobody else to choose, and in a log from before it was recorded. */
export function choiceWords({
  why,
  candidates = [],
}: PayloadMap["review.assigned"]): string | undefined {
  if (why === undefined) return undefined;
  const limited = candidates.flatMap(({ adapter, model, limit }) =>
    limit === undefined ? [] : [`${adapter}/${model} is at its ${limit.what}`],
  );
  if (limited.length === 0) return WHY[why];
  if (limited.length === candidates.length)
    return `${WHY[why]}; every reviewer is at its usage limit`;
  const left = why === "most-independent" ? " left" : "";
  return [`${WHY[why]}${left}`, ...limited].join("; ");
}
