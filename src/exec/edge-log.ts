/**
 * How an edge was chosen, and what let a stage be entered, in one phrase each, for the text log
 * (`ofs log`). Part of `log.ts`; each reads one payload and nothing else.
 */
import type { EdgeConditionPayload, PayloadMap } from "./events.js";

/** The value the condition saw: as it is, or the digest a long value is logged by. */
function sawValue(condition: EdgeConditionPayload): string {
  return condition.digest === undefined
    ? JSON.stringify(condition.value)
    : `sha256 ${condition.digest.slice(0, 12)} (${condition.length} characters)`;
}

/** What a condition that also asked for unchanged work saw; "" for any other. */
function unchangedText(condition: EdgeConditionPayload): string {
  const same = condition.workUnchanged;
  return same === undefined
    ? ""
    : `, the work unchanged since visit ${same.visit}`;
}

/**
 * `by code`, `by <worker>: 2 of 3`, `by output <stage>.<key> = <value>` (and `, the work unchanged
 * since visit <n>` when the condition asked for that), or `by gate <name> = <answer>`;
 * `by condition: none held` for the edge that carries none. An edge
 * taken after the runtime's gate at a visit limit names the answer that let it be taken
 * (docs/execution.md).
 */
export function describeEdgeChoice(
  payload: PayloadMap["edge.chosen"],
  worker: string,
): string {
  const limit = payload.atVisitLimit;
  if (limit === undefined) return choiceText(payload, worker);
  const at = `${limit.answer} at the visit-limit gate of ${limit.stage}`;
  return payload.how === "limit"
    ? `by ${at}`
    : `${choiceText(payload, worker)}, ${at}`;
}

/** What a line says of an edge that entered the plan stage in place of the stage it names; "" for any other. */
export function insteadText(payload: PayloadMap["edge.chosen"]): string {
  return payload.insteadOf === undefined
    ? ""
    : ` [in place of ${payload.insteadOf}: the criteria changed since the proof plan]`;
}

/** How many entries the limit counts, when a round the target caused left some out. */
export function towardText({ towardLimit }: { towardLimit?: number }): string {
  return towardLimit === undefined ? "" : ` (${towardLimit} toward the limit)`;
}

/** Whether the limit counts an entry, and what let one past it. */
export function visitText(payload: PayloadMap["visit.counted"]): string {
  const moved = payload.targetMoved ? ", not counted: the target moved" : "";
  const gate = payload.atLimitGate ? ", allowed at the visit-limit gate" : "";
  const retry = payload.afterRetry ? ", allowed by the retry" : "";
  return `${moved}${gate}${retry}${towardText(payload)}`;
}

/** The choice itself, without what the visit-limit gate added to it. */
function choiceText(
  payload: PayloadMap["edge.chosen"],
  worker: string,
): string {
  if (payload.how === "code") return "by code";
  if (payload.how === "limit") return "by the visit-limit gate";
  if (payload.how === "model")
    return `by ${worker}: ${payload.choice} of ${payload.options.length}`;
  const condition = payload.condition;
  if (condition === undefined) return "by condition: none held";
  const read =
    condition.gate !== undefined
      ? `gate ${condition.gate}`
      : `output ${condition.of}.${condition.output}`;
  return `by ${read} = ${sawValue(condition)}${unchangedText(condition)}`;
}
