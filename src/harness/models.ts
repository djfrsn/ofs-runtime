/**
 * The models an adapter's agent offers on this machine.
 *
 * The agent is started exactly as a run starts it (the same environment handling, and no
 * credential of the runtime's own: the user signs in to the agent themselves). A session is
 * opened in an empty temporary directory, the model and reasoning-level config options it
 * reports are read, and the session and the process are closed again. No prompt is sent, so
 * nothing is spent.
 */
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import { AcpAgentProcess, type AcpProcessOptions } from "./acp-client.js";
import { locateAdapter, type AdapterConfig } from "./adapters.js";
import { buildAgentEnv } from "./env.js";
import { HarnessError } from "./errors.js";
import { findOption, optionChoices } from "./session-setup.js";

interface AdapterModel {
  /** The value to put in a worker's `model` / `harness.model`. */
  id: string;
  /** The label the agent shows for it, when it differs from the id. */
  name?: string;
  /** The group the agent listed it under, when it groups its models. */
  group?: string;
  /** The session is on this one and nobody selected it: the agent's own default. */
  default: boolean;
  /** The session is on this one because `ofs models --model <id>` selected it. */
  selected?: boolean;
}

export interface AdapterModels {
  adapter: string;
  /** The ACP config option the list came from. Absent when the agent reports none. */
  option?: string;
  /**
   * The model a session gets when nothing selects one. Absent when `selected` names one: a model
   * this inspection chose is not the agent's default, and no reader may take it for one.
   */
  default?: string;
  /**
   * The model the session was put on by `ofs models --model <id>`: what the agent reports after
   * the switch (it may resolve the id to a name of its own), else the id that was asked for when
   * the adapter takes the model in its environment and reports no option.
   */
  selected?: string;
  models: AdapterModel[];
  /** The environment variable this adapter passes `harness.model` in, when it has one. */
  env?: string;
  /**
   * The reasoning levels the agent offers for the model the session is on, through the adapter's
   * `reasoningVia` route: what a role's `reasoningLevel` and `ofs run --effort` may be
   * (decision D-run-4). Absent when the agent reports no such option (another model may offer
   * one).
   */
  levels?: AdapterLevels;
}

/** The reasoning levels of one session: the option they came from, the values, and the current one. */
interface AdapterLevels {
  option: string;
  values: string[];
  current: string;
}

export interface ListModelsOptions {
  /** The parent environment of the agent process (the runtime's own). */
  env: NodeJS.ProcessEnv;
  /** Timeout for `initialize` and `session/new`. Default: the ACP client's (120 s). */
  requestTimeoutMs?: number;
  /**
   * Select this model in the session before the levels are read, the way a run does (the driver
   * selects the model and then the reasoning level, which can depend on it). Without it the
   * session keeps the model the agent starts with.
   */
  model?: string;
}

/** The agent's command is missing: an error that says what to do about it. */
function notInstalled(name: string, what: string): HarnessError {
  return new HarnessError(
    "spawn-failed",
    name,
    `Agent \`${name}\` is not installed on this machine: ${what}. Install it, or point \`adapters.${name}.command\` in the machine config ($OFS_HOME/config.yaml) at the ACP agent to run.`,
  );
}

/**
 * Starts the adapter's agent, opens one session in an empty temporary directory and returns the
 * models it offers there. Throws a `HarnessError`: `spawn-failed` when the agent is not
 * installed, `auth-required` when nobody is signed in, `agent-exited`, `timeout` or `protocol`.
 */
export async function listAdapterModels(
  name: string,
  adapter: AdapterConfig,
  options: ListModelsOptions,
): Promise<AdapterModels> {
  const located = locateAdapter(adapter, options.env);
  if (!located.found) throw notInstalled(name, located.what);

  const cwd = realpathSync(mkdtempSync(join(tmpdir(), "ofs-models-")));
  let agent: AcpAgentProcess | undefined;
  try {
    // An adapter that takes the model in its environment (Claude) gets it the way a run gives
    // it: the process is started with it, so the session opens on that model.
    const extra = { ...adapter.env };
    const modelVariable = adapter.modelVia.env;
    if (options.model !== undefined && modelVariable !== undefined)
      extra[modelVariable] = options.model;
    const processOptions: AcpProcessOptions = {
      name,
      command: adapter.command,
      args: adapter.args,
      env: buildAgentEnv(options.env, { strip: adapter.stripEnv, extra }),
      cwd,
      declared: adapter.capabilities,
    };
    if (options.requestTimeoutMs !== undefined)
      processOptions.requestTimeoutMs = options.requestTimeoutMs;
    agent = await AcpAgentProcess.start(processOptions);
    const started = agent;
    // Nothing of this session may run a tool or ask a person; it only answers session/new.
    const meta =
      Object.keys(adapter.sessionMeta).length > 0
        ? adapter.sessionMeta
        : undefined;
    const created = await agent.newSession({
      cwd,
      mcpServers: [],
      ...(meta ? { _meta: meta } : {}),
    });
    try {
      const ask: SelectModelAsk = {
        agent: started,
        name,
        adapter,
        sessionId: created.sessionId,
        options: created.configOptions ?? [],
      };
      if (options.model !== undefined) ask.model = options.model;
      const configOptions = await selectedOptions(ask);
      // `selectedOptions` threw unless the session is really on the asked-for model, so from
      // here the current model is the selected one and is reported as that, never as a default.
      return modelList(name, adapter, configOptions, options.model);
    } finally {
      await started.closeSession(created.sessionId);
    }
  } finally {
    await agent?.close();
    rmSync(cwd, { recursive: true, force: true });
  }
}

interface SelectModelAsk {
  agent: AcpAgentProcess;
  name: string;
  adapter: AdapterConfig;
  sessionId: string;
  options: SessionConfigOption[];
  /** The model to select; without it the session keeps the one it opened with. */
  model?: string;
}

/**
 * The session's config options after the asked-for model was selected, so the reasoning levels
 * are read for that model and not for the agent's default (a run selects the model first too).
 * Every way this can fail is the way a run fails on the same model (`configureSession`): an
 * adapter that cannot select one at all, an id the agent rejects, and an agent that answers but
 * reports the old model — so what this command prints is never for a model a turn could not get.
 */
async function selectedOptions(
  ask: SelectModelAsk,
): Promise<SessionConfigOption[]> {
  const { model } = ask;
  if (model === undefined) return ask.options;
  const option = findOption(ask.options, ask.adapter.modelVia);
  if (!option) {
    // The process was started with the model in its environment, so the session has it already.
    if (ask.adapter.modelVia.env) return ask.options;
    throw new HarnessError(
      "config",
      ask.name,
      `Agent \`${ask.name}\` offers no model option, so model \`${model}\` cannot be selected.`,
    );
  }
  const before = String(option.currentValue);
  if (before === model) return ask.options;
  let updated: SessionConfigOption[];
  try {
    updated = await ask.agent.setConfigOption(ask.sessionId, option.id, model);
  } catch (error) {
    const values = optionChoices(option)
      .map((choice) => choice.value)
      .join(", ");
    throw new HarnessError(
      "config",
      ask.name,
      `Agent \`${ask.name}\` rejected model \`${model}\`. It offers: ${values}.`,
      { cause: error },
    );
  }
  return switchedModel({
    name: ask.name,
    optionId: option.id,
    before,
    model,
    updated,
  });
}

/** What `switchedModel` checks: the answer of `session/set_config_option` against what was asked. */
export interface ModelSwitch {
  name: string;
  /** Id of the model config option, to find in the answer. */
  optionId: string;
  /** The value the option had before the request. */
  before: string;
  /** The model that was asked for. */
  model: string;
  /** The config options the agent answered with. */
  updated: SessionConfigOption[];
}

/**
 * The answered options, or a `config` error when the agent answered without switching. The agent
 * may resolve the id itself (`claude-haiku-4-5` -> `haiku`), so what it reports need not equal
 * what was asked for — but it must have changed, or nothing was selected and the levels read
 * after it would be another model's (the turn driver refuses the same answer).
 */
export function switchedModel(ask: ModelSwitch): SessionConfigOption[] {
  const now = ask.updated.find((o) => o.id === ask.optionId)?.currentValue;
  if (now === undefined || String(now) === ask.before) {
    throw new HarnessError(
      "config",
      ask.name,
      `Agent \`${ask.name}\` did not switch to model \`${ask.model}\` (it reports \`${now === undefined ? "nothing" : String(now)}\`).`,
    );
  }
  return ask.updated;
}

/** The reasoning levels of a session, through the adapter's `reasoningVia` route. */
function levelList(
  adapter: AdapterConfig,
  configOptions: SessionConfigOption[],
): AdapterLevels | undefined {
  const option = findOption(configOptions, adapter.reasoningVia);
  if (!option) return undefined;
  const values = optionChoices(option).map((choice) => choice.value);
  if (values.length === 0) return undefined;
  return { option: option.id, values, current: String(option.currentValue) };
}

/**
 * The models an agent's session config options offer, through the adapter's `modelVia` route.
 * `asked` is the model `--model` selected: the one the session is on is then reported as
 * `selected`, and as `default` only when nothing selected it.
 */
function modelList(
  name: string,
  adapter: AdapterConfig,
  configOptions: SessionConfigOption[],
  asked?: string,
): AdapterModels {
  const result: AdapterModels = { adapter: name, models: [] };
  const levels = levelList(adapter, configOptions);
  if (levels !== undefined) result.levels = levels;
  if (adapter.modelVia.env) result.env = adapter.modelVia.env;
  const option = findOption(configOptions, adapter.modelVia);
  // No model option: with `--model` the adapter took it in the environment (`selectedOptions`
  // refused otherwise), so the id asked for is all this session can say about its model.
  if (!option) {
    if (asked !== undefined) result.selected = asked;
    return result;
  }
  result.option = option.id;
  const current = String(option.currentValue);
  const choices = optionChoices(option);
  if (choices.length === 0) {
    if (asked !== undefined) result.selected = asked;
    return result;
  }
  if (asked === undefined) result.default = current;
  else result.selected = current;
  result.models = choices.map((choice) => {
    const isCurrent = choice.value === current;
    const model: AdapterModel = {
      id: choice.value,
      default: asked === undefined && isCurrent,
    };
    if (asked !== undefined && isCurrent) model.selected = true;
    if (choice.name && choice.name !== choice.value) model.name = choice.name;
    if (choice.group !== undefined) model.group = choice.group;
    return model;
  });
  return result;
}
