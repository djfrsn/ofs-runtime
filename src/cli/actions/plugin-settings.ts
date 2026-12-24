/**
 * The work of `ofs plugin set`, `unset` and `settings`: what a person supplies for a plugin and one
 * factory (docs/plugins.md, "Settings" and "Credentials"). Only the plugin host reads the value of a
 * credential, so nothing here has one to show.
 */
import { sourceText } from "../../plugins/credentials.js";
import { plain } from "../../plugins/errors.js";
import { readDelivery } from "../../plugins/extension-store.js";
import type { Setting } from "../../plugins/settings.js";
import {
  manifestNow,
  missingOf,
  suppliedTo,
  supply,
  unsupply,
  type CredentialState,
  type SettingState,
} from "../../plugins/settings-store.js";
import { readPlugin } from "../../plugins/store.js";
import { readConfig } from "../../registry/config.js";
import { findFactory } from "../../registry/registry.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { json } from "../shared.js";
import { run, runForPerson } from "./plugin.js";

export interface SetFlags {
  factory: string;
  fromEnv?: string;
  fromCommand?: string;
}

const factoryOf = (selector: string, env: NodeJS.ProcessEnv) =>
  findFactory(readConfig(env).factories, selector);

const NEXT = "the runner uses it from the next time it starts the plugin";

export function setAction(
  context: CliContext,
  target: { id: string; name: string; value: string | undefined },
  flags: SetFlags,
): Promise<void> {
  return runForPerson(context, "set what a plugin needs", (env) => {
    const { id, name, value } = target;
    const factory = factoryOf(flags.factory, env);
    const manifest = manifestNow(id, env);
    const { fromEnv, fromCommand } = flags;
    const kept = supply(
      manifest,
      { factory: factory.id, name },
      { value, fromEnv, fromCommand },
      env,
    );
    const about = `${name} of ${id} for ${factory.name} (${factory.id})`;
    const lines =
      "value" in kept
        ? [`set ${about} to ${valueText(kept.value)}; ${NEXT}`]
        : [
            `set the source of ${about}: ${plain(sourceText(kept.source))}`,
            "  its value is read each time the runner starts the plugin for a delivery or a job, and is not kept",
          ];
    if (
      "source" in kept &&
      "env" in kept.source &&
      (env[kept.source.env] ?? "") === ""
    )
      lines.push(
        `  ${kept.source.env} is not set in this terminal: the runner needs it in its own environment`,
      );
    if (readDelivery(factory.id, id, env)?.pausedAt !== undefined)
      lines.push(
        `  ${id} is paused for ${factory.name}, so the runner does not start it; start it again with: ofs plugin enable ${id} --factory ${factory.id}`,
      );
    for (const missing of missingOf(suppliedTo(manifest, factory.id, env)))
      lines.push(
        `  still missing: ${plain(missing.why)}; set it with: ${missing.command}`,
      );
    return lines.join("\n");
  });
}

export function unsetAction(
  context: CliContext,
  { id, name }: { id: string; name: string },
  selector: string,
): Promise<void> {
  return runForPerson(context, "unset what a plugin needs", (env) => {
    const factory = factoryOf(selector, env);
    readPlugin(id, env);
    const there = unsupply({ plugin: id, factory: factory.id }, name, env);
    const about = `${name} of ${id} for ${factory.name} (${factory.id})`;
    return there ? `unset ${about}` : `${about} was not set; nothing to unset`;
  });
}

function valueText(value: string | number | boolean): string {
  if (value === true) return "yes";
  if (value === false) return "no";
  return plain(JSON.stringify(value));
}

function typeText(setting: Setting): string {
  if (setting.type === "choice")
    return `one of ${setting.options.map((option) => JSON.stringify(option)).join(", ")}`;
  return { text: "text", integer: "whole number", boolean: "yes or no" }[
    setting.type
  ];
}

function settingLine({ setting, value, from, problem }: SettingState): string {
  const { name, label, required } = setting;
  const stands =
    value === undefined
      ? "not set"
      : `${valueText(value)}${from === "default" ? " (its default)" : ""}`;
  const wrong = problem === undefined ? "" : `; NOT STARTED: it ${problem}`;
  return `  ${name} (${label}), ${typeText(setting)}${required === true ? ", required" : ""}: ${stands}${wrong}`;
}

function credentialLine({
  credential: { name, label, for: purpose },
  source,
  problem,
}: CredentialState): string {
  const from =
    source === undefined
      ? `NOT STARTED: it ${problem ?? ""}`
      : `from ${plain(sourceText(source))}`;
  return `  credential ${name} (${label}), for: ${purpose}: ${from}`;
}

/** Lists what a plugin declares and what is set for it. It starts nothing and reads no credential. */
export function settingsAction(
  context: CliContext,
  id: string,
  opts: { factory: string; json?: boolean },
): Promise<void> {
  const { io } = context;
  return run(context, (env) => {
    const factory = factoryOf(opts.factory, env);
    const state = suppliedTo(manifestNow(id, env), factory.id, env);
    const { settings, credentials } = state;
    const missing = missingOf(state);
    if (opts.json) {
      json(io, {
        plugin: id,
        factory: { id: factory.id, name: factory.name },
        settings: settings.map(({ setting, ...stands }) => ({
          ...setting,
          ...stands,
        })),
        credentials: credentials.map(({ credential, ...stands }) => ({
          ...credential,
          ...stands,
        })),
        missing,
      });
      return EXIT.ok;
    }
    const lines = [
      `${id} for ${factory.name} (${factory.id})`,
      ...settings.map(settingLine),
      ...credentials.map(credentialLine),
      ...missing.map(({ command }) => `  set it with: ${command}`),
    ];
    if (settings.length + credentials.length === 0)
      lines.push("  declares no settings and no credentials");
    io.stdout(`${lines.join("\n")}\n`);
    return EXIT.ok;
  });
}
