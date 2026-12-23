/** A line of `ofs doctor` for the person whose only agent is not the default harness. */
import {
  claudeAdapterEntry,
  locateAdapter,
  type AdapterConfig,
} from "../../harness/adapters.js";
import { configPath } from "../../registry/config.js";

/**
 * What a person whose only agent is another one reads when the default harness is not signed in:
 * one signed-in agent is enough (decision D-one-harness-1), and workers that name no harness run
 * on `defaultHarness`. Names the agents installed here as programs; empty when there is none.
 */
export function otherAgentHint(
  failed: string,
  adapters: Readonly<Record<string, AdapterConfig>>,
  env: NodeJS.ProcessEnv,
): string {
  const installed = Object.entries(adapters)
    .filter(
      ([type, adapter]) =>
        type !== failed &&
        // Claude Code's adapter is part of this package: being there says nothing of a sign-in.
        adapter.args[0] !== claudeAdapterEntry() &&
        locateAdapter(adapter, env).found,
    )
    .map(([type]) => type)
    .toSorted((a, b) => a.localeCompare(b));
  const first = installed[0];
  if (first === undefined) return "";
  return `\n  one signed-in agent is enough, and ${installed.join(" and ")} ${installed.length === 1 ? "is" : "are"} installed here: to run the workers that name no harness on ${installed.length === 1 ? "it" : first}, set \`defaultHarness: ${first}\` in ${configPath(env)} and give the factory a model it offers (ofs models ${first})`;
}
