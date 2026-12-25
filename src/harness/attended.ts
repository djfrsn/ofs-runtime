/**
 * Whether an agent may work only where a person asked for the work (`AgentWays.attendedUnlessKey`):
 * its own sign-in is a person's, and no key that would lift that reaches it here.
 */
import type { AdapterConfig } from "./adapters.js";
import { buildAgentEnv, stripFor } from "./env.js";

/** The part of an adapter that decides it. */
type Attended = Pick<
  AdapterConfig,
  "ways" | "env" | "stripEnv" | "stripEnvSet"
>;

/** Looks at whether a key is set in what the agent would be started with; the value goes nowhere. */
export function attendedOnly(
  adapter: Attended | undefined,
  env: NodeJS.ProcessEnv,
): boolean {
  const keys = adapter?.ways?.attendedUnlessKey;
  if (adapter === undefined || keys === undefined) return false;
  const passed = buildAgentEnv(env, {
    strip: stripFor(adapter, env),
    extra: adapter.env,
  });
  return !keys.some((name) => (passed[name] ?? "").trim() !== "");
}
