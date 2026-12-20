/**
 * The reasoning level a session runs at. It is read from the agent, never guessed: after the
 * runtime has configured a session, the adapter's `reasoningVia` option (the same option the
 * selection uses) is asked for its current value. The level is `selected` when the worker set
 * `harness.reasoningLevel` and `default` when the agent's own level stands; an agent that
 * offers no such option, or reports no value for it, has none (docs/harness.md).
 */
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import type { TurnReasoning } from "../model/types.js";

export function reportedReasoning(
  option: SessionConfigOption | undefined,
  requested: string | undefined,
): TurnReasoning | undefined {
  // Only a select option names a level; a boolean or an absent one reports nothing.
  if (option === undefined || option.type !== "select") return undefined;
  const level = option.currentValue;
  if (level === "") return undefined;
  return { level, source: requested ? "selected" : "default" };
}
