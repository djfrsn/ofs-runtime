/**
 * The session configuration the scripted agent of `mock-agent.ts` reports: its mode, model and
 * reasoning-level options, the model a session opens on, and what a `session/load` leaves out.
 * The environment variables that steer it are listed in that file's header.
 */
import type { SessionConfigOption } from "@agentclientprotocol/sdk";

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
  ].filter((option) => option.id !== hiddenOption(config));
}

/** What the agent advertises at `initialize`. */
export interface MockCapabilities {
  loadSession: boolean;
  mcpCapabilities: { http: boolean; sse: boolean };
  /** `session/close`, which a client may use to end one session without closing the process. */
  sessionCapabilities?: { close: Record<string, never> };
}

/**
 * The capabilities this agent reports. `MOCK_CLOSE` adds `session/close` to them, so a client
 * that abandons a session asks the agent to drop it; `MOCK_CLOSE=hang` then never answers that
 * request, which is the shape that must not take a recovery down with it.
 */
export function mockCapabilities(): MockCapabilities {
  const caps: MockCapabilities = {
    loadSession: process.env["MOCK_LOAD"] !== "0",
    mcpCapabilities: {
      http: process.env["MOCK_HTTP_MCP"] !== "0",
      sse: false,
    },
  };
  if (process.env["MOCK_CLOSE"] !== undefined)
    caps.sessionCapabilities = { close: {} };
  return caps;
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
