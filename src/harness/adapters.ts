/**
 * Adapter configuration. An adapter is plain data: how to start an ACP agent and what it
 * can do. The runtime ships presets for `claude-code`, `codex`, `opencode` and `antigravity`; the
 * machine config can add adapters or override preset fields, so any ACP agent works by config alone.
 * `locateAdapter` answers whether that agent is installed on this machine.
 */
import { accessSync, constants, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { delimiter, isAbsolute, join } from "node:path";
import { z } from "zod";
import type { Diagnostic, JsonObject } from "../model/types.js";
import { removedKey } from "../registry/removed-keys.js";
import { CLAUDE_SIGN_IN, type AgentWays } from "./agent-ways.js";
import { antigravityAdapter } from "./antigravity.js";
import type { AdapterLaunch } from "./launch.js";
import { DEFAULT_BILLING_KEYS, HARNESS_LIST_VARIABLE } from "./env.js";
import type { LimitDialect } from "./limits.js";
import type { SavedOutputLayout } from "./permissions-saved.js";

interface McpTransportSupport {
  stdio: boolean;
  http: boolean;
  sse: boolean;
}

/** What an adapter can do. Checked against the factory before a run and against `initialize` at session start. */
export interface AdapterCapabilities {
  /** The agent implements `session/load`, so a conversation survives a process restart. */
  loadSession: boolean;
  /** MCP server transports the agent accepts in `session/new`. */
  mcp: McpTransportSupport;
  /** The worker's `harness.model` can be selected (config option or environment variable). */
  modelSelection: boolean;
  /** The worker's `harness.reasoningLevel` can be selected. */
  reasoningLevel: boolean;
  /** The agent sends `session/request_permission` for tool calls, so the runtime's policy applies. */
  permissionRequests: boolean;
  /**
   * The agent takes a message into a turn that is running (`_session/steering`), as this adapter
   * was tried to do. Used only with an agent that also reports it at `initialize`, so an older
   * version of one is asked nothing it does not know. Not a setting of the machine config.
   */
  steering: boolean;
}

/** How a session setting (model, reasoning level) reaches the agent. */
export interface SettingRoute {
  /** ACP session config option ids to try, in order (`session/set_config_option`). */
  configOptions: string[];
  /** ACP config option category to fall back on (e.g. `model`, `thought_level`). */
  category?: string;
  /** Environment variable set on the adapter process. Processes are then keyed by its value. */
  env?: string;
}

export interface AdapterConfig {
  /** Executable. Resolved through `PATH` unless absolute. */
  command: string;
  args: string[];
  /** How its processes are started, for the agents of a benchmark trial (`sandbox.ts`). Set by the runtime. */
  launch?: AdapterLaunch;
  /** Extra environment variables for the adapter process (values are never logged). */
  env: Record<string, string>;
  /**
   * Environment variable names removed from the adapter's environment so a subscription
   * credential is used instead of API credit. Empty to keep them (opt-out).
   */
  stripEnv: string[];
  /** The machine config set `stripEnv` itself: the list is applied as written (`stripFor`). */
  stripEnvSet?: true;
  capabilities: AdapterCapabilities;
  modelVia: SettingRoute;
  reasoningVia: SettingRoute;
  /**
   * How the worker's system prompt reaches the agent:
   * `meta` sends it as `_meta.systemPrompt.append` on `session/new` and `session/load`
   * (the Claude adapter's mechanism); `prompt` prepends it to the first prompt of a new session.
   */
  systemPrompt: "meta" | "prompt";
  /** Where the agent goes its own way in the protocol. Set by a preset, not by the machine config. */
  ways?: AgentWays;
  /** Merged into `_meta` of every `session/new` and `session/load`. */
  sessionMeta: JsonObject;
  /** Session mode (config option `mode`) to select after a session is opened, e.g. one in which the agent asks for permission. */
  mode?: string;
  /**
   * Where the agent saves output too long for the conversation, when the runtime knows it: its
   * file tool may read there (`permissions-saved.ts`). Set by a preset, not by the machine config.
   */
  savedOutput?: SavedOutputLayout;
  /**
   * Merged over `sessionMeta` for a turn that only writes text (`TurnKind` `title` and `sort`): it
   * takes the agent's own tools away, whose description is most of what such a turn would cost.
   * Set by a preset, not by the machine config.
   */
  textOnlyMeta?: JsonObject;
  /** How the agent reports its usage limit (`limits.ts`). Set by a preset, not by the machine config. */
  limits?: LimitDialect;
}

/** Tools whose use the Claude adapter is told to always ask about (`permissions.ask` rules). */
const CLAUDE_ASK_TOOLS = [
  "Bash",
  "Read",
  "Glob",
  "Grep",
  "Edit",
  "Write",
  "NotebookEdit",
  "WebFetch",
  "WebSearch",
];

const FULL_MCP: McpTransportSupport = { stdio: true, http: true, sse: true };

let claudeEntry: string | undefined;
/** The Claude ACP adapter's program, found once a process: its package exports only the library. */
export function claudeAdapterEntry(): string {
  const require = createRequire(import.meta.url);
  claudeEntry ??= require
    .resolve("@agentclientprotocol/claude-agent-acp/package.json")
    .replace(/package\.json$/, join("dist", "index.js"));
  return claudeEntry;
}

/** The built-in adapter presets. */
export function builtinAdapters(): Record<string, AdapterConfig> {
  return {
    "claude-code": {
      // The adapter is a Node script; start it with this Node binary, never from PATH.
      command: process.execPath,
      args: [claudeAdapterEntry()],
      // Without it the model's thinking comes without its text (docs/harness.md, "What came back").
      env: { CLAUDE_CODE_THINKING_DISPLAY: "summarized" },
      stripEnv: ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN"],
      capabilities: {
        loadSession: true,
        mcp: FULL_MCP,
        modelSelection: true,
        reasoningLevel: true,
        permissionRequests: true,
        steering: true,
      },
      modelVia: {
        configOptions: ["model"],
        category: "model",
        env: "ANTHROPIC_MODEL",
      },
      // Also in the environment: the agent offers its option only for the models its own list
      // knows, and a model newer than that list still takes the level this way (decision 440).
      reasoningVia: {
        configOptions: ["effort"],
        category: "thought_level",
        env: "CLAUDE_CODE_EFFORT_LEVEL",
      },
      systemPrompt: "meta",
      sessionMeta: {
        claudeCode: {
          options: {
            // Ignore the user's own settings files (allow lists, hooks, plugins, env) and
            // their MCP servers, and make the adapter ask before every tool that matters.
            settingSources: [],
            strictMcpConfig: true,
            settings: { permissions: { ask: CLAUDE_ASK_TOOLS } },
          },
        },
      },
      mode: "default",
      savedOutput: "claude-code",
      textOnlyMeta: { claudeCode: { options: { tools: [] } } },
      limits: "claude-code",
      ways: { signIn: CLAUDE_SIGN_IN, callEnds: "text-id" },
    },
    codex: {
      command: "codex-acp",
      args: [],
      env: {},
      stripEnv: ["OPENAI_API_KEY"],
      capabilities: {
        loadSession: true,
        mcp: { stdio: true, http: true, sse: false },
        modelSelection: true,
        reasoningLevel: true,
        // This preset selects no `mode` and sends no `sessionMeta`, so Codex runs in its own
        // default mode: it has its own sandbox and has never sent `session/request_permission`
        // in a real turn, so the runtime's permission policy decides nothing for it. A machine
        // that configures Codex to ask sets `permissionRequests: true` under `adapters.codex`
        // in the machine config (docs/harness.md, "Agents that do not ask").
        permissionRequests: false,
        steering: true,
      },
      modelVia: { configOptions: ["model"], category: "model" },
      reasoningVia: {
        configOptions: ["reasoning_effort"],
        category: "thought_level",
      },
      systemPrompt: "prompt",
      sessionMeta: {},
      limits: "codex",
      ways: { callEnds: "usage" },
    },
    opencode: {
      command: "opencode",
      args: ["acp"],
      env: {},
      stripEnv: [...DEFAULT_BILLING_KEYS],
      capabilities: {
        loadSession: true,
        // OpenCode 2.5.1 reports no SSE, and a preset that declares it starts no turn there.
        mcp: { stdio: true, http: true, sse: false },
        modelSelection: true,
        reasoningLevel: true,
        permissionRequests: true,
        steering: true,
      },
      modelVia: { configOptions: ["model"], category: "model" },
      reasoningVia: { configOptions: ["effort"], category: "thought_level" },
      systemPrompt: "prompt",
      sessionMeta: {},
      limits: "opencode",
      ways: { callEnds: "text-id" },
    },
    antigravity: antigravityAdapter(),
  };
}

// ---------------------------------------------------------------------------
// Finding the agent on this machine
// ---------------------------------------------------------------------------

/** The full path of `command`: itself when absolute and present, else the first hit on `PATH`. */
function commandPath(
  command: string,
  env: NodeJS.ProcessEnv,
): string | undefined {
  if (isAbsolute(command)) return existsSync(command) ? command : undefined;
  for (const dir of (env["PATH"] ?? "").split(delimiter).filter(Boolean)) {
    const candidate = join(dir, command);
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      // not here
    }
  }
  return undefined;
}

/** Whether an adapter's agent is installed here: its command, and the script of a Node entry. */
interface AdapterLocation {
  found: boolean;
  /** Describes the result either way. */
  what: string;
}

export function locateAdapter(
  adapter: AdapterConfig,
  env: NodeJS.ProcessEnv,
): AdapterLocation {
  const command = commandPath(adapter.command, env);
  if (!command)
    return { found: false, what: `${adapter.command} not found on PATH` };
  const script = adapter.args[0];
  if (script !== undefined && isAbsolute(script) && /\.[cm]?js$/.test(script)) {
    return existsSync(script)
      ? { found: true, what: "adapter entry found" }
      : {
          found: false,
          what: "adapter entry script is missing (reinstall ofs-runtime)",
        };
  }
  return { found: true, what: `${adapter.command} found` };
}

/**
 * What a person whose only agent is another one reads when the chosen harness is not signed in
 * and no variable of theirs chose it: one signed-in agent is enough (940), and one line of the
 * home's env file names it. A line for `ofs doctor`. Names the agents installed here as
 * programs; empty when there is none.
 */
export function otherAgentHint(
  failed: string,
  adapters: Readonly<Record<string, AdapterConfig>>,
  at: { env: NodeJS.ProcessEnv; home: string },
  chosen: { type: string; source: string },
): string {
  const { source } = chosen;
  // Only for the harness the runtime chose, and not when a variable of the person's named it:
  // they know which agent it is.
  if (chosen.type !== failed) return "";
  if (source !== "default" && source !== "configured") return "";
  const installed = Object.entries(adapters)
    .filter(
      ([type, adapter]) =>
        type !== failed &&
        // Claude Code's adapter is part of this package: being there says nothing of a sign-in.
        adapter.args[0] !== claudeAdapterEntry() &&
        locateAdapter(adapter, at.env).found,
    )
    .map(([type]) => type)
    .toSorted((a, b) => a.localeCompare(b));
  const first = installed[0];
  if (first === undefined) return "";
  const where = join(at.home, ".env");
  // A config an older `ofs register` wrote names `claude-code` itself, and the config wins.
  const how =
    source === "configured"
      ? `set \`defaultHarness: ${first}\` in the machine config, or remove that line and write ${HARNESS_LIST_VARIABLE}=${installed.join(",")} in ${where}`
      : `write ${HARNESS_LIST_VARIABLE}=${installed.join(",")} in ${where}`;
  return `\n  one signed-in agent is enough, and ${installed.join(" and ")} ${installed.length === 1 ? "is" : "are"} installed here: ${how} (the agents you are signed in to, the first makes the change; docs/config.md)`;
}

// ---------------------------------------------------------------------------
// Machine-config overrides
// ---------------------------------------------------------------------------

const jsonObject = z.record(z.string(), z.json());

/** The machine config's `adapters`: a mapping from harness type to adapter settings. */
const adapterOverridesSchema = z.record(z.string(), z.unknown());

const settingRouteSchema = z
  .object({
    configOptions: z.array(z.string()).optional(),
    category: z.string().optional(),
    env: z.string().optional(),
  })
  .strict();

const capabilitiesSchema = z
  .object({
    loadSession: z.boolean().optional(),
    mcp: z
      .object({
        stdio: z.boolean().optional(),
        http: z.boolean().optional(),
        sse: z.boolean().optional(),
      })
      .strict()
      .optional(),
    modelSelection: z.boolean().optional(),
    reasoningLevel: z.boolean().optional(),
    permissionRequests: z.boolean().optional(),
    hooks: removedKey("adapters.*.capabilities.hooks", "hooks are not run"),
  })
  .strict();

const adapterOverrideSchema = z
  .object({
    command: z.string().min(1).optional(),
    args: z.array(z.string()).optional(),
    env: z.record(z.string(), z.string()).optional(),
    /** `true`: the default billing keys and the preset's own; `false`: strip nothing; a list: exactly these names. */
    stripEnv: z.union([z.boolean(), z.array(z.string())]).optional(),
    capabilities: capabilitiesSchema.optional(),
    modelVia: settingRouteSchema.optional(),
    reasoningVia: settingRouteSchema.optional(),
    systemPrompt: z.enum(["meta", "prompt"]).optional(),
    sessionMeta: jsonObject.optional(),
    mode: z.string().optional(),
  })
  .strict();

const NO_CAPABILITIES: AdapterCapabilities = {
  loadSession: false,
  mcp: { stdio: false, http: false, sse: false },
  modelSelection: false,
  reasoningLevel: false,
  permissionRequests: false,
  steering: false,
};

function mergeRoute(
  base: SettingRoute,
  over: z.infer<typeof settingRouteSchema> | undefined,
): SettingRoute {
  if (!over) return base;
  const merged: SettingRoute = {
    configOptions: over.configOptions ?? base.configOptions,
  };
  const category = over.category ?? base.category;
  const env = over.env ?? base.env;
  if (category !== undefined) merged.category = category;
  if (env !== undefined) merged.env = env;
  return merged;
}

function mergeAdapter(
  base: AdapterConfig,
  over: z.infer<typeof adapterOverrideSchema>,
): AdapterConfig {
  const caps = over.capabilities;
  const merged: AdapterConfig = {
    command: over.command ?? base.command,
    args: over.args ?? base.args,
    env: { ...base.env, ...over.env },
    stripEnv:
      over.stripEnv === undefined
        ? base.stripEnv
        : over.stripEnv === true
          ? [...new Set([...DEFAULT_BILLING_KEYS, ...base.stripEnv])]
          : over.stripEnv === false
            ? []
            : over.stripEnv,
    capabilities: {
      loadSession: caps?.loadSession ?? base.capabilities.loadSession,
      mcp: {
        stdio: caps?.mcp?.stdio ?? base.capabilities.mcp.stdio,
        http: caps?.mcp?.http ?? base.capabilities.mcp.http,
        sse: caps?.mcp?.sse ?? base.capabilities.mcp.sse,
      },
      modelSelection: caps?.modelSelection ?? base.capabilities.modelSelection,
      reasoningLevel: caps?.reasoningLevel ?? base.capabilities.reasoningLevel,
      permissionRequests:
        caps?.permissionRequests ?? base.capabilities.permissionRequests,
      steering: base.capabilities.steering,
    },
    modelVia: mergeRoute(base.modelVia, over.modelVia),
    reasoningVia: mergeRoute(base.reasoningVia, over.reasoningVia),
    systemPrompt: over.systemPrompt ?? base.systemPrompt,
    sessionMeta: over.sessionMeta ?? base.sessionMeta,
  };
  if (base.ways !== undefined) merged.ways = base.ways;
  const mode = over.mode ?? base.mode;
  if (mode !== undefined) merged.mode = mode;
  if (base.savedOutput !== undefined) merged.savedOutput = base.savedOutput;
  if (base.textOnlyMeta !== undefined) merged.textOnlyMeta = base.textOnlyMeta;
  if (base.limits !== undefined) merged.limits = base.limits;
  if (over.stripEnv !== undefined) merged.stripEnvSet = true;
  return merged;
}

/**
 * Builds the adapter table: built-in presets, then the machine config's `adapters` entries.
 * An entry with a preset's name overrides only the fields it sets; a new name must set `command`.
 */
/** The adapter table by harness type, and what was wrong with the machine config's entries. */
interface ResolvedAdapters {
  adapters: Record<string, AdapterConfig>;
  diagnostics: Diagnostic[];
}

export function resolveAdapters(
  overrides: unknown = undefined,
): ResolvedAdapters {
  const adapters = builtinAdapters();
  const diagnostics: Diagnostic[] = [];
  if (overrides === undefined || overrides === null)
    return { adapters, diagnostics };
  const entries = adapterOverridesSchema.safeParse(overrides);
  if (!entries.success) {
    diagnostics.push({
      code: "adapters/invalid",
      severity: "error",
      message:
        "The machine config `adapters` must be a mapping from harness type to adapter settings.",
    });
    return { adapters, diagnostics };
  }
  for (const [name, raw] of Object.entries(entries.data)) {
    const parsed = adapterOverrideSchema.safeParse(raw ?? {});
    if (!parsed.success) {
      const issues = parsed.error.issues
        .map((i) => `${i.path.join(".") || "(entry)"}: ${i.message}`)
        .join("; ");
      diagnostics.push({
        code: "adapters/invalid",
        severity: "error",
        message: `Adapter \`${name}\` in the machine config is invalid: ${issues}`,
      });
      continue;
    }
    const base = adapters[name];
    if (!base && !parsed.data.command) {
      diagnostics.push({
        code: "adapters/missing-command",
        severity: "error",
        message: `Adapter \`${name}\` is not a built-in preset, so it must set \`command\`.`,
      });
      continue;
    }
    adapters[name] = mergeAdapter(
      base ?? {
        command: "",
        args: [],
        env: {},
        stripEnv: [...DEFAULT_BILLING_KEYS],
        capabilities: NO_CAPABILITIES,
        modelVia: { configOptions: ["model"], category: "model" },
        reasoningVia: { configOptions: [], category: "thought_level" },
        systemPrompt: "prompt",
        sessionMeta: {},
      },
      parsed.data,
    );
  }
  return { adapters, diagnostics };
}
