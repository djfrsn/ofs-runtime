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
      : [
          select(
            "model",
            "model",
            ["mock-small", "mock-large"],
            ["Mock Small", "Mock Large"],
          ),
        ]),
    select(
      "effort",
      "thought_level",
      large ? ["low", "high", "extra"] : ["low", "high"],
    ),
  ].filter((option) => option.id !== hiddenOption(config));
}

/**
 * The model a session opens on: the one an adapter passed in `MOCK_MODEL`, with an `-alias`
 * suffix resolved away — an agent that takes a model in its environment may well report a name
 * of its own for it (Claude reports `sonnet` for `claude-sonnet-4-5`).
 */
export function openingConfig(): MockConfig {
  const model = process.env["MOCK_MODEL"];
  return model ? { model: model.replace(/-alias$/, "") } : {};
}
