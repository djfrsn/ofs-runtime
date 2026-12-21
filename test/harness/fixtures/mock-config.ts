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
  ): SessionConfigOption => ({
    id,
    name: id,
    category,
    type: "select",
    currentValue: config[id] ?? values[0] ?? "",
    options: values.map((value, i) => ({ value, name: names[i] ?? value })),
  });
  const large = config["model"] === "mock-large";
  return [
    select("mode", "mode", ["auto", "ask"]),
    ...(process.env["MOCK_MODELS"] === "0"
      ? []
      : [select("model", "model", MODELS, ["Mock Small", "Mock Large"])]),
    select(
      "effort",
      "thought_level",
      large ? ["low", "high", "extra"] : ["low", "high"],
    ),
  ].filter((option) => option.id !== hiddenOption(config));
}

/**
 * The model a session opens on: the one an adapter passed in `MOCK_MODEL`, under the name this
 * agent reports for it. A value it cannot resolve to one of its models leaves its **own default**
 * selected and is not reported anywhere — which is what Claude's adapter does with an
 * `ANTHROPIC_MODEL` it does not know, and what a reader of this session must not mistake for the
 * model that was asked for.
 */
export function openingConfig(): MockConfig {
  const asked = process.env["MOCK_MODEL"];
  const model = asked === undefined ? undefined : resolveModel(asked);
  return model !== undefined && MODELS.includes(model) ? { model } : {};
}
