/**
 * Session setup helpers: the `_meta` and MCP servers sent with `session/new` and
 * `session/load`, the selection of mode, model and reasoning level, and the first prompt.
 */
import type {
  McpServer,
  SessionConfigOption,
  SessionModeState,
} from "@agentclientprotocol/sdk";
import type { EffectiveWorker, Json, JsonObject } from "../model/types.js";
import type { AcpAgentProcess } from "./acp-client.js";
import type { AdapterConfig, SettingRoute } from "./adapters.js";
import { mcpTransport } from "./capabilities.js";
import { HarnessError } from "./errors.js";
import type { HarnessEventListener } from "./events.js";

function isObject(value: Json | undefined): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Deep merge of plain objects; arrays and scalars of `over` replace those of `base`. */
function mergeMeta(base: JsonObject, over: JsonObject): JsonObject {
  const out: JsonObject = { ...base };
  for (const [key, value] of Object.entries(over)) {
    const current = out[key];
    out[key] =
      isObject(current) && isObject(value) ? mergeMeta(current, value) : value;
  }
  return out;
}

/** The environment variable that carries the worker's model, for adapters that take it that way. */
export function modelEnvOf(
  adapter: AdapterConfig,
  worker: EffectiveWorker,
): Record<string, string> {
  const variable = adapter.modelVia.env;
  const model = worker.harness.model;
  return variable && model ? { [variable]: model } : {};
}

/** `_meta` for `session/new` and `session/load`: the adapter's `sessionMeta`, plus the worker's system prompt for `meta` adapters. */
export function sessionMeta(
  adapter: AdapterConfig,
  worker: EffectiveWorker,
): JsonObject | undefined {
  let meta: JsonObject = { ...adapter.sessionMeta };
  if (adapter.systemPrompt === "meta" && worker.prompt.trim()) {
    meta = mergeMeta(meta, { systemPrompt: { append: worker.prompt } });
  }
  return Object.keys(meta).length > 0 ? meta : undefined;
}

function stringMap(value: Json | undefined): { name: string; value: string }[] {
  if (!isObject(value)) return [];
  return Object.entries(value)
    .filter((e): e is [string, string] => typeof e[1] === "string")
    .map(([name, v]) => ({ name, value: v }));
}

/** Converts the worker's OFS `mcpServers` map to ACP `McpServer` entries. */
export function toAcpMcpServers(servers: JsonObject): McpServer[] {
  const out: McpServer[] = [];
  for (const [name, entry] of Object.entries(servers)) {
    if (!isObject(entry)) continue;
    const transport = mcpTransport(entry);
    if (transport === "stdio") {
      const args = Array.isArray(entry["args"])
        ? entry["args"].filter((a): a is string => typeof a === "string")
        : [];
      out.push({
        name,
        command: String(entry["command"]),
        args,
        env: stringMap(entry["env"]),
      });
    } else if (transport === "http" || transport === "sse") {
      out.push({
        type: transport,
        name,
        url: String(entry["url"]).trim(),
        headers: stringMap(entry["headers"]),
      });
    }
  }
  return out;
}

/** Composes the first prompt of a new session: system prompt (for `prompt` adapters), replayed context, then the turn. */
export function composeFirstPrompt(
  adapter: AdapterConfig,
  worker: EffectiveWorker,
  prompt: string,
  replayContext?: string,
): string {
  const parts: string[] = [];
  if (adapter.systemPrompt === "prompt" && worker.prompt.trim()) {
    parts.push(
      `<worker-instructions>\n${worker.prompt.trim()}\n</worker-instructions>`,
    );
  }
  if (replayContext?.trim()) {
    parts.push(
      `<earlier-context>\nThis conversation was restarted. What happened before:\n${replayContext.trim()}\n</earlier-context>`,
    );
  }
  if (parts.length === 0) return prompt;
  return `${parts.join("\n\n")}\n\n${prompt}`;
}

/** One selectable value of a select option, with its label and the group it was listed under. */
export interface OptionChoice {
  value: string;
  name: string;
  group?: string;
}

/** All selectable values of a select option, with their labels (groups flattened). */
export function optionChoices(option: SessionConfigOption): OptionChoice[] {
  if (option.type !== "select") return [];
  const choices: OptionChoice[] = [];
  for (const entry of option.options) {
    if ("options" in entry && Array.isArray(entry.options)) {
      for (const o of entry.options)
        choices.push({ value: o.value, name: o.name, group: entry.name });
    } else if ("value" in entry) {
      choices.push({ value: entry.value, name: entry.name });
    }
  }
  return choices;
}

/** All selectable values of a select option (flattening groups). */
function optionValues(option: SessionConfigOption): string[] {
  return optionChoices(option).map((c) => c.value);
}

/** The config option a setting route points at: the first id it lists, else the first of its category. */
export function findOption(
  options: SessionConfigOption[],
  route: SettingRoute,
): SessionConfigOption | undefined {
  for (const id of route.configOptions) {
    const found = options.find((o) => o.id === id);
    if (found) return found;
  }
  return route.category
    ? options.find((o) => o.category === route.category)
    : undefined;
}

function currentValue(
  option: SessionConfigOption | undefined,
): string | undefined {
  if (!option) return undefined;
  return String(option.currentValue);
}

export interface ConfigureContext {
  process: AcpAgentProcess;
  adapterName: string;
  adapter: AdapterConfig;
  worker: EffectiveWorker;
  sessionId: string;
  sessionKey: string;
  configOptions: SessionConfigOption[];
  modes?: SessionModeState | null;
  /** True when the adapter process was started with the model in its environment. */
  modelInEnv: boolean;
  emit?: HarnessEventListener;
}

async function selectMode(
  ctx: ConfigureContext,
  options: SessionConfigOption[],
): Promise<SessionConfigOption[]> {
  const wanted = ctx.adapter.mode;
  if (!wanted) return options;
  const option = options.find((o) => o.id === "mode" || o.category === "mode");
  if (option) {
    if (currentValue(option) === wanted) return options;
    if (!optionValues(option).includes(wanted)) {
      throw new HarnessError(
        "config",
        ctx.adapterName,
        `Agent \`${ctx.adapterName}\` does not offer session mode \`${wanted}\`; permission requests might not reach the runtime.`,
      );
    }
    const updated = await ctx.process.setConfigOption(
      ctx.sessionId,
      option.id,
      wanted,
    );
    const now = currentValue(updated.find((o) => o.id === option.id));
    if (now !== wanted) {
      throw new HarnessError(
        "config",
        ctx.adapterName,
        `Agent \`${ctx.adapterName}\` did not switch to session mode \`${wanted}\` (it reports \`${now}\`).`,
      );
    }
    ctx.emit?.({
      type: "config",
      sessionKey: ctx.sessionKey,
      setting: "mode",
      requested: wanted,
      selected: wanted,
      via: "configOption",
    });
    return updated;
  }
  if (ctx.modes) {
    if (ctx.modes.currentModeId === wanted) return options;
    if (!ctx.modes.availableModes.some((m) => m.id === wanted)) {
      throw new HarnessError(
        "config",
        ctx.adapterName,
        `Agent \`${ctx.adapterName}\` does not offer session mode \`${wanted}\`.`,
      );
    }
    await ctx.process.setMode(ctx.sessionId, wanted);
    ctx.emit?.({
      type: "config",
      sessionKey: ctx.sessionKey,
      setting: "mode",
      requested: wanted,
      selected: wanted,
      via: "configOption",
    });
    return options;
  }
  throw new HarnessError(
    "config",
    ctx.adapterName,
    `Agent \`${ctx.adapterName}\` reports no session modes, so mode \`${wanted}\` cannot be selected.`,
  );
}

/**
 * Whether a failed `session/set_config_option` is about the **value** that was asked for, and may
 * therefore be reported as one the agent rejected. A value an agent refuses comes back as its
 * answer to the request (a `protocol` error); an exit, a timeout, a missing sign-in and a
 * cancellation are the agent's own state. Reporting those as a rejected model would hide the
 * cause and tell a caller a fresh session could help, when the process is already gone
 * (decision D-run-6).
 */
export function aboutTheValue(error: unknown): boolean {
  return !(error instanceof HarnessError) || error.code === "protocol";
}

/** What `selectedModel` decides on: the agent's answer to a model `session/set_config_option`. */
export interface ModelSwitch {
  adapterName: string;
  /** Id of the model config option, to find in the answer. */
  optionId: string;
  /** The value the option had before the request. */
  before: string;
  /** The model that was asked for. */
  wanted: string;
  /** The config options the agent answered with. */
  answered: SessionConfigOption[];
}

/**
 * The model the session is on after a model request the agent **answered** (an id it refuses
 * comes back as a rejection, with the ids it offers, before this). The agent may resolve the id
 * to a name of its own (`claude-haiku-4-5` to `haiku`), so what it reports need not be the id
 * asked for: it is the model asked for when the agent reports that id, or reports another name
 * than the option had — the agent moved the session. An answer that leaves the old value is a
 * `config` error, because nothing was selected and everything read after it (the reasoning
 * levels, the turn itself) would be another model's (decision D-run-4).
 *
 * Only what the agent itself reports decides this. A model put in the process environment is a
 * request like any other and never proof: an agent that does not read the variable, or cannot
 * resolve what it holds, keeps the model it had, and nothing the runtime knows tells those two
 * apart from a resolved alias. A session whose model went that way is therefore not asked again
 * at all (`selectModel`) — what its picker reports is the model in use, and is reported as that.
 *
 * The turn driver and `ofs models --model` decide this here, together: the command never reports
 * a model a turn would refuse, and never refuses one a turn would take.
 */
export function selectedModel(ask: ModelSwitch): string {
  const now = ask.answered.find((o) => o.id === ask.optionId)?.currentValue;
  const selected = now === undefined ? undefined : String(now);
  if (
    selected === undefined ||
    (selected === ask.before && selected !== ask.wanted)
  ) {
    throw new HarnessError(
      "config",
      ask.adapterName,
      `Agent \`${ask.adapterName}\` did not switch to model \`${ask.wanted}\` (it reports \`${selected ?? "nothing"}\`).`,
    );
  }
  return selected;
}

async function selectModel(
  ctx: ConfigureContext,
  options: SessionConfigOption[],
): Promise<SessionConfigOption[]> {
  const wanted = ctx.worker.harness.model;
  if (!wanted) return options;
  const option = findOption(options, ctx.adapter.modelVia);
  if (!option) {
    if (ctx.modelInEnv && ctx.adapter.modelVia.env) {
      ctx.emit?.({
        type: "config",
        sessionKey: ctx.sessionKey,
        setting: "model",
        requested: wanted,
        selected: wanted,
        via: "env",
      });
      return options;
    }
    throw new HarnessError(
      "config",
      ctx.adapterName,
      `Agent \`${ctx.adapterName}\` offers no model option, so model \`${wanted}\` cannot be selected.`,
    );
  }
  const before = String(option.currentValue);
  if (before === wanted) {
    ctx.emit?.({
      type: "config",
      sessionKey: ctx.sessionKey,
      setting: "model",
      requested: wanted,
      selected: wanted,
      via: ctx.modelInEnv ? "env" : "configOption",
    });
    return options;
  }
  // The model went into the process environment, so the session opened on whatever the agent made
  // of it. Asking its picker for the id again proves nothing — an agent that ignored the variable
  // can answer and keep the model it had — so the picker is not set, and what it reports is the
  // model this turn runs on. The event carries both, which is where the two can be compared.
  if (ctx.modelInEnv) {
    ctx.emit?.({
      type: "config",
      sessionKey: ctx.sessionKey,
      setting: "model",
      requested: wanted,
      selected: before,
      via: "env",
    });
    return options;
  }
  let updated: SessionConfigOption[];
  try {
    updated = await ctx.process.setConfigOption(
      ctx.sessionId,
      option.id,
      wanted,
    );
  } catch (error) {
    // An agent that is gone, timed out or not signed in did not reject this model: that failure
    // is reported as it is, so nobody reads it as a model to fix (decision D-run-6).
    if (!aboutTheValue(error)) throw error;
    const values = optionValues(option).join(", ");
    throw new HarnessError(
      "config",
      ctx.adapterName,
      `Agent \`${ctx.adapterName}\` rejected model \`${wanted}\`. It offers: ${values}.`,
      { cause: error },
    );
  }
  const selected = selectedModel({
    adapterName: ctx.adapterName,
    optionId: option.id,
    before,
    wanted,
    answered: updated,
  });
  // The agent resolved the request itself (e.g. `claude-haiku-4-5` -> `haiku`); report what it chose.
  ctx.emit?.({
    type: "config",
    sessionKey: ctx.sessionKey,
    setting: "model",
    requested: wanted,
    selected,
    via: "configOption",
  });
  return updated;
}

async function selectReasoning(
  ctx: ConfigureContext,
  options: SessionConfigOption[],
): Promise<SessionConfigOption[]> {
  const wanted = ctx.worker.harness.reasoningLevel;
  if (!wanted) return options;
  const option = findOption(options, ctx.adapter.reasoningVia);
  if (!option) {
    throw new HarnessError(
      "config",
      ctx.adapterName,
      `Agent \`${ctx.adapterName}\` offers no reasoning level option for this model, so \`${wanted}\` cannot be selected.`,
    );
  }
  const values = optionValues(option);
  const value = values.find((v) => v.toLowerCase() === wanted.toLowerCase());
  if (!value) {
    throw new HarnessError(
      "config",
      ctx.adapterName,
      `Agent \`${ctx.adapterName}\` does not offer reasoning level \`${wanted}\`. It offers: ${values.join(", ")}.`,
    );
  }
  if (currentValue(option) === value) return options;
  const updated = await ctx.process.setConfigOption(
    ctx.sessionId,
    option.id,
    value,
  );
  const selected = currentValue(updated.find((o) => o.id === option.id));
  if (selected !== value) {
    throw new HarnessError(
      "config",
      ctx.adapterName,
      `Agent \`${ctx.adapterName}\` did not switch to reasoning level \`${value}\` (it reports \`${selected}\`).`,
    );
  }
  ctx.emit?.({
    type: "config",
    sessionKey: ctx.sessionKey,
    setting: "reasoningLevel",
    requested: wanted,
    selected: value,
    via: "configOption",
  });
  return updated;
}

/**
 * Selects the adapter's permission mode, then the worker's model, then its reasoning level (which can depend on the model).
 * Returns the model in use: the value the agent reports for its model option (its own name, e.g.
 * `haiku`), which is the only account of the model this session really is on; the id that was
 * asked for only when the agent reports no model option at all and the adapter passed it in the
 * environment, where nothing else can be known about it (decision D-run-4).
 */
export async function configureSession(
  ctx: ConfigureContext,
): Promise<{ model?: string }> {
  let options = ctx.configOptions;
  options = await selectMode(ctx, options);
  options = await selectModel(ctx, options);
  await selectReasoning(ctx, options);
  const reported = currentValue(findOption(options, ctx.adapter.modelVia));
  const model =
    reported ?? (ctx.modelInEnv ? ctx.worker.harness.model : undefined);
  return model !== undefined ? { model } : {};
}
