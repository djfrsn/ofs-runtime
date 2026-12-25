/**
 * The session configuration the scripted agent of `mock-agent.ts` reports: its mode, model and
 * reasoning-level options, the model a session opens on, and what a `session/load` leaves out.
 * The environment variables that steer it are listed in that file's header.
 */
import type {
  SessionConfigOption,
  SessionModeState,
  SessionUpdate,
} from "@agentclientprotocol/sdk";

/** A session's config option values, as the mock agent keeps them (option id to value). */
export type MockConfig = Record<string, string>;

/** Not an option: the mock agent marks a session it continued from disk with it. */
export const LOADED_KEY = "loaded";

/** The models this agent offers, under the names it reports for them. */
const MODELS = ["mock-small", "mock-large"];

/**
 * The model an id names, as this agent resolves it: `<id>-alias` is another name for `<id>`, the
 * way `claude-sonnet-4-5` is another name for what Claude's picker calls `sonnet`. An id it
 * cannot resolve to one of its models comes back unchanged, for the caller to refuse.
 */
export function resolveModel(value: string): string {
  return value.replace(/-alias$/, "");
}

/**
 * The option a session leaves out: with `MOCK_LOAD=no-effort` a session continued from disk
 * (`LOADED_KEY`) reports no reasoning option, which ACP allows — a load need not report every
 * option `session/new` did. It stays left out of the answers to `session/set_config_option` too,
 * so selecting the mode or the model does not quietly bring it back.
 */
function hiddenOption(config: MockConfig): string {
  // `MOCK_EFFORT=0`: an agent that offers no reasoning option at all.
  if (process.env["MOCK_EFFORT"] === "0") return "effort";
  const loaded = config[LOADED_KEY] === "1";
  return loaded && process.env["MOCK_LOAD"] === "no-effort" ? "effort" : "";
}

/**
 * The options a session reports. `mock-large` offers one reasoning level more than `mock-small`,
 * because an agent may offer its levels per model (Codex reports them once a model is chosen).
 */
export function configOptions(config: MockConfig): SessionConfigOption[] {
  const select = (
    id: string,
    category: string,
    values: string[],
    names: string[] = values,
    // The value to report when the session has none and the option lists nothing to pick from.
    fallback = values[0] ?? "",
  ): SessionConfigOption => ({
    id,
    name: id,
    category,
    type: "select",
    currentValue: config[id] ?? fallback,
    options: values.map((value, i) => ({ value, name: names[i] ?? value })),
  });
  const large = config["model"] === "mock-large";
  // `one`: the option says which model the session is on and lists nothing to change it with,
  // which an agent may do for a model it was configured with outside the session.
  const ids = process.env["MOCK_MODELS"] === "one" ? [] : MODELS;
  return [
    select("mode", "mode", ["auto", "ask"]),
    ...(process.env["MOCK_MODELS"] === "0"
      ? []
      : [
          select(
            "model",
            "model",
            ids,
            ["Mock Small", "Mock Large"],
            "mock-small",
          ),
        ]),
    select(
      "effort",
      "thought_level",
      large ? ["low", "high", "extra"] : ["low", "high"],
    ),
  ]
    .filter((option) => option.id !== hiddenOption(config))
    .filter((option) => option.id !== "mode" || !setModeLevel());
}

/**
 * `MOCK_SET_MODE=<level>`: an agent with session modes (`session/set_mode`) in place of a `mode`
 * option, which, as it switches mode, changes its own reasoning level to `<level>` and says so
 * with a `config_option_update`; the `session/set_mode` answer carries no options.
 */
function setModeLevel(): string | undefined {
  return process.env["MOCK_SET_MODE"];
}

/** The `modes` of a `session/new` answer: only with `MOCK_SET_MODE`. */
export function sessionModes() {
  if (setModeLevel() === undefined) return {};
  const availableModes = ["auto", "ask"].map((id) => ({ id, name: id }));
  const modes = {
    currentModeId: "auto",
    availableModes,
  } satisfies SessionModeState;
  return { modes };
}

/**
 * `MOCK_AFTER_SET=<level>`: after it answers a change of its reasoning level (`step` `effort`),
 * the agent moves to `<level>` and announces it; `MOCK_AFTER_NEW=<level>`: the same after it
 * answers `session/new` (`step` `new`). The update to send right after the answer, if any.
 */
export function changeAfter(
  config: MockConfig,
  step: string,
): SessionUpdate | undefined {
  const name = step === "new" ? "MOCK_AFTER_NEW" : "MOCK_AFTER_SET";
  const level = process.env[name];
  if (level === undefined || (step !== "new" && step !== "effort"))
    return undefined;
  config["effort"] = level;
  return {
    sessionUpdate: "config_option_update",
    configOptions: configOptions(config),
  };
}

/**
 * `MOCK_ECHO=1`: an agent that repeats each answer to a change of an option as an update, which
 * arrives while the next answer is awaited. The update to send as a change is asked for.
 */
export function echoed(config: MockConfig): SessionUpdate | undefined {
  if (process.env["MOCK_ECHO"] !== "1") return undefined;
  return {
    sessionUpdate: "config_option_update",
    configOptions: configOptions(config),
  };
}

/** Switches a session's mode; the update to send for the level it changed with it, if any. */
export function switchMode(
  config: MockConfig,
  modeId: string,
): SessionUpdate | undefined {
  config["mode"] = modeId;
  const level = setModeLevel();
  if (level === undefined) return undefined;
  config["effort"] = level;
  // `MOCK_SET_MODE_MODEL=<model>`: the mode change moves the model too.
  const model = process.env["MOCK_SET_MODE_MODEL"];
  if (model !== undefined) config["model"] = model;
  return {
    sessionUpdate: "config_option_update",
    configOptions: configOptions(config),
  };
}

/** What the agent advertises at `initialize`. It implements no `session/close`. */
export function mockCapabilities() {
  return {
    loadSession: process.env["MOCK_LOAD"] !== "0",
    mcpCapabilities: {
      http: process.env["MOCK_HTTP_MCP"] !== "0",
      sse: false,
    },
  };
}

/**
 * Whether this agent keeps the model it has, however it is asked for another: `sticky` answers
 * `session/set_config_option` and changes nothing, and `sticky-blind` does that **and** does not
 * read `MOCK_MODEL` either — an agent nothing the runtime does can move, which is why neither
 * route is ever read as proof that a model was applied.
 */
export function keepsItsModel(): boolean {
  const mode = process.env["MOCK_MODELS"];
  return mode === "sticky" || mode === "sticky-blind";
}

/**
 * The model a session opens on: the one an adapter passed in `MOCK_MODEL`, under the name this
 * agent reports for it. A value it cannot resolve to one of its models leaves its **own default**
 * selected and is not reported anywhere — which is what Claude's adapter does with an
 * `ANTHROPIC_MODEL` it does not know, and what a reader of this session must not mistake for the
 * model that was asked for. `sticky-blind` ignores the variable altogether.
 */
export function openingConfig(): MockConfig {
  const asked = process.env["MOCK_MODEL"];
  if (process.env["MOCK_MODELS"] === "sticky-blind") return {};
  const model = asked === undefined ? undefined : resolveModel(asked);
  return model !== undefined && MODELS.includes(model) ? { model } : {};
}
