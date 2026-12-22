/**
 * A session's config options as the agent reports them: the values of a select, the option a
 * setting goes through, and the value an option holds.
 */
import type { SessionConfigOption } from "@agentclientprotocol/sdk";
import type { TurnResult } from "../model/types.js";
import type { SettingRoute } from "./adapters.js";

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
export function optionValues(option: SessionConfigOption): string[] {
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
