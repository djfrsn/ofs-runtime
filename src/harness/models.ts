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
  /** The agent reports this one as the session's current model. */
  default: boolean;
}

export interface AdapterModels {
  adapter: string;
  /** The ACP config option the list came from. Absent when the agent reports none. */
  option?: string;
  /** The model a session gets when none is selected. */
  default?: string;
  models: AdapterModel[];
  /** The environment variable this adapter passes `harness.model` in, when it has one. */
  env?: string;
  /**
   * The reasoning levels the agent offers for the session's default model, through the adapter's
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
    const processOptions: AcpProcessOptions = {
      name,
      command: adapter.command,
      args: adapter.args,
      env: buildAgentEnv(options.env, {
        strip: adapter.stripEnv,
        extra: adapter.env,
      }),
      cwd,
      declared: adapter.capabilities,
    };
    if (options.requestTimeoutMs !== undefined)
      processOptions.requestTimeoutMs = options.requestTimeoutMs;
    agent = await AcpAgentProcess.start(processOptions);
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
      return modelList(name, adapter, created.configOptions ?? []);
    } finally {
      await agent.closeSession(created.sessionId);
    }
  } finally {
    await agent?.close();
    rmSync(cwd, { recursive: true, force: true });
  }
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

/** The models an agent's session config options offer, through the adapter's `modelVia` route. */
function modelList(
  name: string,
  adapter: AdapterConfig,
  configOptions: SessionConfigOption[],
): AdapterModels {
  const result: AdapterModels = { adapter: name, models: [] };
  const levels = levelList(adapter, configOptions);
  if (levels !== undefined) result.levels = levels;
  if (adapter.modelVia.env) result.env = adapter.modelVia.env;
  const option = findOption(configOptions, adapter.modelVia);
  if (!option) return result;
  result.option = option.id;
  const current = String(option.currentValue);
  const choices = optionChoices(option);
  if (choices.length === 0) return result;
  result.default = current;
  result.models = choices.map((choice) => {
    const model: AdapterModel = {
      id: choice.value,
      default: choice.value === current,
    };
    if (choice.name && choice.name !== choice.value) model.name = choice.name;
    if (choice.group !== undefined) model.group = choice.group;
    return model;
  });
  return result;
}
