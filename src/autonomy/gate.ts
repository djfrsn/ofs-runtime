/**
 * What the executor calls where a gate opens. The rest of the feature is loaded only for a gate
 * that has a policy, so a factory without one runs as before.
 */
import type { NewEvent } from "../exec/events.js";
import { isObject } from "../load/json.js";
import type { Gate } from "../model/types.js";
import type { AssessAsk } from "./assess.js";

function hasPolicy(gate: Gate): boolean {
  const x = gate.ext["x-ofs"];
  return isObject(x) && isObject(x["autonomy"]);
}

/** The `autonomy.assessed` of a gate that opens because its stage is done; undefined without a policy. */
export async function assessOpening(
  ask: AssessAsk,
): Promise<NewEvent | undefined> {
  if (!hasPolicy(ask.gate)) return undefined;
  const { assessGate } = await import("./assess.js");
  return assessGate(ask);
}
