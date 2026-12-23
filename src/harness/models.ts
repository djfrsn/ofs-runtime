/**
 * The models an adapter's agent offers on this machine.
 *
 * The agent is started exactly as a run starts it (the same environment handling, and no
 * credential of the runtime's own: the user signs in to the agent themselves). A session is
 * opened in an empty temporary directory, the model and reasoning-level config options it
 * reports are read, and the session and the process are closed again. No prompt is sent, so
 * nothing is spent.
 */
import { mkdtempSync, realpathSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import { AcpAgentProcess, type AcpProcessOptions } from "./acp-client.js";
import { locateAdapter, type AdapterConfig } from "./adapters.js";
import { buildAgentEnv, stripFor } from "./env.js";
import { HarnessError } from "./errors.js";
import { findOption, optionChoices } from "./options.js";
import { aboutTheValue, selectedModel } from "./session-setup.js";

interface AdapterModel {
  /** The value to put in a worker's `model` / `harness.model`. */
  id: string;
  /** The label the agent shows for it, when it differs from the id. */
  name?: string;
  /** The group the agent listed it under, when it groups its models. */
  group?: string;
  /** The agent reports the session is on this one, and nobody asked for a model: its default. */
  default: boolean;
  /** The agent reports the session is on this one, and `ofs models --model <id>` asked for one. */
  selected?: boolean;
}

export interface AdapterModels {
  adapter: string;
  /** The ACP config option the list came from. Absent when the agent reports none. */
  option?: string;
  /**
   * The model a session gets when nothing asks for one. Absent when `asked` names one: the model
   * of such a session is not the agent's default, and no reader may take it for one.
   */
  default?: string;
  /**
   * The model id `ofs models --model <id>` asked the agent for. It is what was **requested**, not
   * what is in use: `selected` says what the agent answered with, and the two differ when the
   * agent resolves an id to a name of its own and when it could not use the id at all.
   */
  asked?: string;
  /**
   * The model the **agent** reports for this session, read from its model option after the id of
   * `asked` was given to it. Absent when the agent reports no model option: nothing then
   * confirms which model the session is on, and the id of `asked` must not be read as one
   * (decision 399).
   */
  selected?: string;
  models: AdapterModel[];
  /** The environment variable this adapter passes `harness.model` in, when it has one. */
  env?: string;
  /**
   * The reasoning levels the agent offers for the model the session is on, through the adapter's
   * `reasoningVia` route: what a role's `reasoningLevel` and `ofs run --effort` may be
   * (decision 399). Absent when the agent reports no such option (another model may offer
   * one).
   */
  levels?: AdapterLevels;
  /**
   * The environment variable a run passes the reasoning level in, set only when the agent reports
   * no reasoning option for this session's model: the level then reaches the agent this way alone,
   * and nothing checks it against a list (decision 440).
   */
  levelEnv?: string;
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
      env: buildAgentEnv(options.env, {
        strip: stripFor(adapter, options.env),
        extra,
      }),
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
    await removeSessionFolder(cwd);
  }
}

/**
 * Removes the session's temporary folder once the agent has been closed. `close()` has waited for
 * the agent's exit, and that is not yet the folder being free: Windows reports a process as ended
 * a moment before it lets go of the folder the process stood in, a process the agent started may
 * still stand there (on Windows `close()` reaches the agent alone), and an agent that outlived
 * every signal still does. Nothing says when the folder is free, so it is asked again: `rm` tries
 * once more, each time 100 ms later than the last, on exactly the errors a held folder gives
 * (`EBUSY`, `EPERM`, `ENOTEMPTY`), for about two seconds in all.
 *
 * A folder that is still held then is left to the system's own clearing of its temporary
 * directory. It never throws: the folder is working data, and failing to remove it must not
 * replace what the agent answered, or the error it gave, with one about a folder.
 */
async function removeSessionFolder(path: string): Promise<void> {
  try {
    await rm(path, {
      recursive: true,
      force: true,
      maxRetries: 6,
      retryDelay: 100,
    });
  } catch {
    // Left where it is, as said above.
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
 * are read for that model and not for the agent's default. The model is selected exactly as a
 * run selects it (`configureSession`), down to the decision of whether the agent's answer really
 * put the session on it (`selectedModel`) and the message when it did not: an adapter that
 * cannot select one at all, an id the agent rejects, and an agent that answers the request
 * without selecting anything each fail here as they fail there, so this command neither reports
 * a model a turn could not get nor refuses one a turn would take (decision 399).
 *
 * An adapter with a model environment variable had it from the moment the process started, and
 * its session's picker is asked for it as well: the variable is a request and not proof, so an
 * agent that ignores it, or cannot resolve what it holds, must still refuse the id or move to it
 * — otherwise this command would list the levels of a model nobody asked about. Only an agent
 * that reports no picker at all is taken at its word, because nothing else is there to ask.
 */
async function selectedOptions(
  ask: SelectModelAsk,
): Promise<SessionConfigOption[]> {
  const { model } = ask;
  if (model === undefined) return ask.options;
  const option = findOption(ask.options, ask.adapter.modelVia);
  if (!option) {
    // No picker to confirm it with: the environment is the only route this adapter has, and
    // which ids that agent accepts is its own business.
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
    // An agent that is gone, timed out or not signed in did not reject this model (401).
    if (!aboutTheValue(error)) throw error;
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
  selectedModel({
    adapterName: ask.name,
    optionId: option.id,
    before,
    wanted: model,
    answered: updated,
    // The variable carried the same id when the process started (`describeAdapter`).
    inEnv:
      ask.adapter.modelVia.env !== undefined &&
      !optionChoices(option).some((choice) => choice.value === model),
  });
  return updated;
}

/**
 * How a reasoning level reaches this session's model: the levels of the agent's option, through
 * the adapter's `reasoningVia` route, or without such an option the variable the adapter passes
 * the level in. An option that lists no values gives neither: a turn refuses every level there.
 */
function levelRoute(
  adapter: AdapterConfig,
  configOptions: SessionConfigOption[],
): Pick<AdapterModels, "levels" | "levelEnv"> {
  const option = findOption(configOptions, adapter.reasoningVia);
  if (!option) {
    const variable = adapter.reasoningVia.env;
    return variable ? { levelEnv: variable } : {};
  }
  const values = optionChoices(option).map((choice) => choice.value);
  if (values.length === 0) return {};
  const current = String(option.currentValue);
  return { levels: { option: option.id, values, current } };
}

/**
 * The models an agent's session config options offer, through the adapter's `modelVia` route.
 * `asked` is the id `--model` gave the agent; the model the **agent** reports for the session is
 * `selected`, or `default` when nothing was asked for. An agent that reports no model option
 * confirms no model at all, so only `asked` is recorded for such a session.
 */
function modelList(
  name: string,
  adapter: AdapterConfig,
  configOptions: SessionConfigOption[],
  asked?: string,
): AdapterModels {
  const result: AdapterModels = {
    adapter: name,
    models: [],
    ...levelRoute(adapter, configOptions),
  };
  if (adapter.modelVia.env) result.env = adapter.modelVia.env;
  if (asked !== undefined) result.asked = asked;
  const option = findOption(configOptions, adapter.modelVia);
  if (!option) return result;
  result.option = option.id;
  // The option's value is the agent's own account of the model, with a list of ids to choose
  // from or without one: an agent may report the model in use and offer no way to change it.
  const current = String(option.currentValue);
  if (asked === undefined) result.default = current;
  else result.selected = current;
  result.models = optionChoices(option).map((choice) => {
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
