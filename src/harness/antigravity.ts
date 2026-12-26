/**
 * The preset of Google's Antigravity CLI (`agy acp`). What it was seen to do, and what it was not,
 * is in docs/harness.md, "Antigravity"; the capabilities below are the ones that were tried.
 */
import type { AdapterConfig } from "./adapters.js";

/**
 * The folder the runtime's sessions of `agy` keep their settings and conversations in. The agent
 * reads a relative path below the person's home folder. In a folder of its own, the allow rules,
 * hooks, MCP servers and plugins the person gave their own `agy` are not read, so none of them lets
 * a call past the runtime's permission policy.
 */
const OWN_FOLDER = ".gemini/ofs-runtime";

/**
 * What a repository can hold that lets a call past the policy, which `agy` has no switch for. A
 * hook answers a permission request before the runtime hears of it (tried on 2026-12-25). By
 * Google's documentation a plugin brings hooks, an MCP configuration starts programs, an agent
 * sets its own rule for commands, a manifest names such parts in another place, and
 * `.gemini/config.json` names another folder to read them from. Rules, skills and workflows only
 * tell the agent something, so they are not here.
 */
const OPENS_CALLS: readonly string[] = [
  ...[".agents", ".agent", "_agents", "_agent"].flatMap((folder) =>
    [
      "hooks.json",
      "mcp_config.json",
      "plugins",
      "plugins.json",
      "agents",
      "agents.json",
    ].map((name) => `${folder}/${name}`),
  ),
  ".gemini/config.json",
];

/** The keys `agy` takes in place of a person's sign-in. */
const KEYS: readonly string[] = ["GEMINI_API_KEY", "GOOGLE_API_KEY"];

export function antigravityAdapter(): AdapterConfig {
  return {
    command: "agy",
    args: ["acp", "--gemini-dir", OWN_FOLDER],
    env: {},
    stripEnv: [...KEYS],
    capabilities: {
      loadSession: true,
      mcp: { stdio: true, http: true, sse: false },
      modelSelection: true,
      reasoningLevel: true,
      permissionRequests: true,
      // It takes a second `session/prompt` into a running turn, and not `_session/steering`.
      steering: false,
    },
    modelVia: { configOptions: ["model"], category: "model" },
    reasoningVia: {
      configOptions: ["thought_level"],
      category: "thought_level",
    },
    // Under `_meta.antigravity`: the agent does not read `_meta.systemPrompt`, and does not say so.
    systemPrompt: "meta",
    sessionMeta: {},
    // The mode in which it asks before an edit, a command and an MCP tool.
    mode: "default",
    limits: "antigravity",
    thinking: "summary",
    ways: {
      metaName: "antigravity",
      endsOnRefusal: true,
      // The update comes while the next answer is awaited, and would else outrank it.
      echoesAnswers: true,
      repositoryFiles: OPENS_CALLS,
      // Google asks for a key where nobody prompts (docs/harness.md, "Google's terms").
      attendedUnlessKey: KEYS,
    },
  };
}
