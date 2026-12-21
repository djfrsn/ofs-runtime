/**
 * Session setup helpers: the `_meta` and MCP servers sent with `session/new` and
 * `session/load`, the selection of mode, model and reasoning level, and the first prompt.
 */
import type {
  McpServer,
  SessionConfigOption,
  SessionModeState,
} from "@agentclientprotocol/sdk";
import type {
  EffectiveWorker,
  Json,
  JsonObject,
  TurnResult,
} from "../model/types.js";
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

/** The environment variable that carries the worker's reasoning level, for adapters that take it that way too. */
export function reasoningEnvOf(
  adapter: AdapterConfig,
  worker: EffectiveWorker,
): Record<string, string> {
  const variable = adapter.reasoningVia.env;
  const level = worker.harness.reasoningLevel;
  return variable && level ? { [variable]: level } : {};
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

export function currentValue(
  option: SessionConfigOption | undefined,
): string | undefined {
  if (!option) return undefined;
  return String(option.currentValue);
}

/**
 * The level the agent reports on its `reasoningVia` option: `selected` when it is the
 * `reasoningLevel` the worker carried (its own, its role's or `--effort`), else `default`, the
 * agent's own. Undefined for no such option, no value or a non-select: nothing is guessed (405).
 */
export function reportedReasoning(
  option: SessionConfigOption | undefined,
  requested: string | undefined,
): TurnResult["reasoning"] {
  if (option?.type !== "select" || option.currentValue === "") return undefined;
  const level = option.currentValue;
  const asked = requested?.toLowerCase() === level.toLowerCase();
  return { level, source: asked ? "selected" : "default" };
}

/** What the agent reports for a session once the runtime has configured it. */
export interface SessionSettings {
  model?: string;
  reasoning?: TurnResult["reasoning"];
}

export interface ConfigureContext {
  /** The two calls a session's settings are made with. */
  process: Pick<AcpAgentProcess, "setConfigOption" | "setMode">;
  adapterName: string;
  adapter: AdapterConfig;
  worker: EffectiveWorker;
  sessionId: string;
  sessionKey: string;
  configOptions: SessionConfigOption[];
  modes?: SessionModeState | null;
  /** True when the adapter process was started with the model in its environment. */
  modelInEnv: boolean;
  /** True when the adapter process was started with the reasoning level in its environment. */
  reasoningInEnv?: boolean;
  emit?: HarnessEventListener;
  /** The options as the agent last gave them, by an update or an answer, when watched (405). */
  latest?: () => SessionConfigOption[] | undefined;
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
 * (decision 401).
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
  /**
   * The adapter also put the model in the agent's environment before the session opened, and the
   * id is not one the option lists: the agent knows it under a name of its own.
   */
  inEnv: boolean;
}

/**
 * The model the session is on after a model request the agent **answered** (an id it refuses
 * comes back as a rejection, with the ids it offers, before this). The agent may resolve the id
 * to a name of its own (`claude-haiku-4-5` to `haiku`), so what it reports need not be the id
 * asked for: it is the model asked for when the agent reports that id, and when it reports
 * another name than the option held — the agent moved the session, under a name of its own.
 *
 * An answer that leaves the value the option already had is a `config` error, with one exception.
 * Such an answer proves nothing was selected, and the turn and the reasoning levels read after it
 * would be another model's. The exception is an adapter that put the model in the agent's
 * environment before the session opened (decision 390): that agent opened on the model and
 * reports it under its own name (`claude-opus-5-5` reads back as `opus`), and it has now also
 * accepted a request for the same id, which it rejects for an id it does not know. The exception
 * holds only for an id the option does not list: a listed id is the option's own name for a
 * model, and an option that does not move to it was not selected. An agent that
 * ignores both the variable and the request cannot be told apart from it by this answer; the
 * model id the agent reports with each turn is what shows that (399). Without the variable,
 * the message names the value the agent does report, which is the one to configure instead.
 *
 * The turn driver and `ofs models --model` decide this here, together: the command never reports
 * a model a turn would refuse, and never refuses one a turn would take.
 */
export function selectedModel(ask: ModelSwitch): string {
  const now = ask.answered.find((o) => o.id === ask.optionId)?.currentValue;
  const selected = now === undefined ? undefined : String(now);
  if (
    selected === undefined ||
    (selected === ask.before && selected !== ask.wanted && !ask.inEnv)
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
  let updated: SessionConfigOption[];
  try {
    updated = await ctx.process.setConfigOption(
      ctx.sessionId,
      option.id,
      wanted,
    );
  } catch (error) {
    // An agent that is gone, timed out or not signed in did not reject this model: that failure
    // is reported as it is, so nobody reads it as a model to fix (decision 401).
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
    inEnv: ctx.modelInEnv && !optionValues(option).includes(wanted),
  });
  if (selected === before) {
    // The environment had selected it before the session opened (decision 390).
    ctx.emit?.({
      type: "config",
      sessionKey: ctx.sessionKey,
      setting: "model",
      requested: wanted,
      selected,
      via: "env",
    });
    return updated;
  }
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
    if (ctx.reasoningInEnv) {
      // The agent offers the option only for models its own list knows. The level went to it
      // in its environment before the session opened; the agent does not confirm it, and the
      // record says which way it went (decision 440).
      ctx.emit?.({
        type: "config",
        sessionKey: ctx.sessionKey,
        setting: "reasoningLevel",
        requested: wanted,
        selected: wanted,
        via: "env",
      });
      return options;
    }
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
  let updated: SessionConfigOption[];
  try {
    updated = await ctx.process.setConfigOption(
      ctx.sessionId,
      option.id,
      value,
    );
  } catch (error) {
    // The agent can take the option away when the model changes and say so a moment after it
    // answered the model request: the list read above still held it, and the agent now refuses
    // it. With the level in its environment that is the case above, not a failure (decision 440).
    const latest = ctx.latest?.();
    if (
      ctx.reasoningInEnv &&
      latest !== undefined &&
      findOption(latest, ctx.adapter.reasoningVia) === undefined
    ) {
      ctx.emit?.({
        type: "config",
        sessionKey: ctx.sessionKey,
        setting: "reasoningLevel",
        requested: wanted,
        selected: wanted,
        via: "env",
      });
      return latest;
    }
    throw error;
  }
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
 * Returns the model in use. `selectModel` has confirmed it by then, or thrown, so this is the id
 * the turn really ran on: the exact one when the adapter passed it in the environment, which
 * selects a version a picker's name can stand for several of (`claude-haiku-4-5`, which the
 * built-in prices have an entry for, against the `haiku` the option reports); else the value the
 * agent reports for its model option, when it reports one.
 */
export async function configureSession(
  ctx: ConfigureContext,
): Promise<SessionSettings> {
  // Each step reads the options as the agent last gave them, when they are watched (405).
  const now = (given: SessionConfigOption[]) => ctx.latest?.() ?? given;
  let options = ctx.configOptions;
  options = now(await selectMode(ctx, options));
  options = now(await selectModel(ctx, options));
  options = now(await selectReasoning(ctx, options));
  const model =
    ctx.modelInEnv && ctx.worker.harness.model
      ? ctx.worker.harness.model
      : currentValue(findOption(options, ctx.adapter.modelVia));
  return model !== undefined ? { model } : {};
}
