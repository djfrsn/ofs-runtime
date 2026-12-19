/**
 * How an edge was chosen, in one phrase, for the text log (`ofs log`). Part of `log.ts`; it reads
 * one `edge.chosen` payload and nothing else.
 */
import type { EdgeConditionPayload, PayloadMap } from "./events.js";

/** The value the condition saw: as it is, or the digest a long value is logged by. */
function sawValue(condition: EdgeConditionPayload): string {
  return condition.digest === undefined
    ? JSON.stringify(condition.value)
    : `sha256 ${condition.digest.slice(0, 12)} (${condition.length} characters)`;
}

/**
 * `by code`, `by <worker>: 2 of 3`, `by output <stage>.<key> = <value>`, or
 * `by gate <name> = <answer>`; `by condition: none held` for the edge that carries none.
 */
export function describeEdgeChoice(
  payload: PayloadMap["edge.chosen"],
  worker: string,
): string {
  if (payload.how === "code") return "by code";
  if (payload.how === "model")
    return `by ${worker}: ${payload.choice} of ${payload.options.length}`;
  const condition = payload.condition;
  if (condition === undefined) return "by condition: none held";
  const read =
    condition.gate !== undefined
      ? `gate ${condition.gate}`
      : `output ${condition.of}.${condition.output}`;
  return `by ${read} = ${sawValue(condition)}`;
}
