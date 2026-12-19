/**
 * The environment of an agent child process.
 *
 * The child gets the parent's environment minus billing keys (so a subscription credential
 * or the machine login is used instead of API credit) and minus the markers that make a
 * child Claude Code believe it runs nested inside another Claude Code session. Provider
 * routing (`ANTHROPIC_BASE_URL`, `CLAUDE_CODE_USE_BEDROCK`, `CLAUDE_CODE_USE_VERTEX`,
 * `AWS_*`, `CLAUDE_CONFIG_DIR`, ...) is kept, except for a route and the credential that
 * authenticates against it, which travel together (`CREDENTIAL_PAIRS`). The runtime never reads
 * or logs values.
 */

/** API keys that bill API credit. The default strip list when an adapter does not name its own. */
export const DEFAULT_BILLING_KEYS: readonly string[] = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "OPENAI_API_KEY",
];

/**
 * Variables a Claude Code session sets for its own children. Inherited by an agent the
 * runtime starts (for example when the runtime runs under an agent's MCP server), they tie
 * the child to the parent session: entrypoint and SDK identity, the parent's session ids,
 * and the parent app's messaging socket. They are always removed.
 */
export const NESTED_SESSION_MARKERS: readonly string[] = [
  "CLAUDECODE",
  "CLAUDE_CODE_ENTRYPOINT",
  "CLAUDE_AGENT_SDK_VERSION",
  "CLAUDE_CODE_SESSION_ID",
  "CLAUDE_CODE_HOST_SESSION_ID",
  "CLAUDE_CODE_CHILD_SESSION",
  "CLAUDE_CODE_SESSION_ATTENDED",
  "CLAUDE_CODE_MESSAGING_SOCKET",
  "CLAUDE_CODE_MESSAGING_TOKEN",
  "CLAUDE_PID",
];

/** A route to a provider and the credential that authenticates against it: one credential in two variables. */
interface CredentialPair {
  route: string;
  credential: string;
}

/**
 * Pairs that are one credential together. A gateway's `ANTHROPIC_BASE_URL` only works with the
 * token that authenticates against it, so `stripEnv` governs the two as one (decision 228):
 * when it names **either** half and the parent has that half, both halves go. A pair the parent
 * does not hold is never touched, so a base URL without a token stays what it is: provider
 * routing. After the adapter's own `env` has been applied, a pair this build took apart is
 * checked once more on the environment the child really gets: a route that `env` brought back
 * without its credential is dropped (nothing could answer it), while a credential without a
 * route is kept, because it reaches the provider's default endpoint.
 */
const CREDENTIAL_PAIRS = [
  { route: "ANTHROPIC_BASE_URL", credential: "ANTHROPIC_AUTH_TOKEN" },
] satisfies readonly CredentialPair[];

/** Set in every agent child so runtime commands can tell they are being run by an agent. */
export const AGENT_SESSION_MARKER = "OFS_AGENT_SESSION";

export interface AgentEnvOptions {
  /** Names to remove (the adapter's `stripEnv`). */
  strip: readonly string[];
  /** Variables the adapter config adds. Applied after stripping. */
  extra?: Record<string, string>;
}

/** Builds the environment for an agent child from the parent's environment. */
export function buildAgentEnv(
  parent: NodeJS.ProcessEnv | Record<string, string | undefined>,
  options: AgentEnvOptions,
): Record<string, string> {
  const remove = new Set<string>([...options.strip, ...NESTED_SESSION_MARKERS]);
  // The pairs this build takes apart: the strip list names a half the parent holds, whichever
  // of the two it names, so the other half goes with it.
  const broken = CREDENTIAL_PAIRS.filter((pair) =>
    [pair.route, pair.credential].some(
      (name) => remove.has(name) && parent[name] !== undefined,
    ),
  );
  for (const pair of broken) {
    remove.add(pair.route);
    remove.add(pair.credential);
  }
  const env: Record<string, string> = {};
  for (const [name, value] of Object.entries(parent)) {
    if (value === undefined || remove.has(name)) continue;
    env[name] = value;
  }
  for (const [name, value] of Object.entries(options.extra ?? {}))
    env[name] = value;
  // After the adapter's `env`: a route it brought back without its credential would send every
  // turn somewhere nothing can answer.
  for (const pair of broken)
    if (env[pair.credential] === undefined) delete env[pair.route];
  env[AGENT_SESSION_MARKER] = "1";
  return env;
}
