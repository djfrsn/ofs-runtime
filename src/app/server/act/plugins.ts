/**
 * Enables and disables a plugin for a factory for the page, through the functions
 * `ofs plugin enable` and `ofs plugin disable` call. A person's acts alone, each recorded
 * (`setting-changes.ts`). Installing, linking and removing one stay commands: they take a folder
 * of the machine.
 */
import type { Acts } from "../../act.js";
import type {
  PluginDisableBody,
  PluginEnableBody,
  SettingChanged,
} from "../../act-settings.js";
import { ofsHome } from "../../../exec/home.js";
import { plain, PluginError } from "../../../plugins/errors.js";
import { resumeDelivery } from "../../../plugins/extension-store.js";
import { manifestNow } from "../../../plugins/settings-store.js";
import {
  bindingsOf,
  disablePlugin,
  enablePlugin,
  readPlugin,
} from "../../../plugins/store.js";
import { subscribedKey } from "../../../plugins/subscription.js";
import { readConfig } from "../../../registry/config.js";
import { ActRefused, shell } from "./refused.js";
import { PERSON_ONLY } from "./register.js";
import { recorded } from "./setting-changes.js";
import { sayTyped } from "./typed-folder.js";

type Verb = "enable" | "disable";

const commandOf = (verb: Verb, { plugin, factory }: PluginDisableBody) =>
  shell(["ofs", "plugin", verb, plugin, "--factory", factory]);

const inOrder = (names: readonly string[]) => names.toSorted().join("\n");

/** Whether the plugin asks now for exactly what the person was shown. */
function asksAsShown(body: PluginEnableBody, env: NodeJS.ProcessEnv): boolean {
  const {
    permissions,
    events,
    credentials = [],
  } = manifestNow(body.plugin, env);
  return (
    inOrder(permissions) === inOrder(body.permissions) &&
    inOrder(events.map(subscribedKey)) === inOrder(body.events) &&
    inOrder(credentials.map(({ name }) => name)) === inOrder(body.credentials)
  );
}

function refusalOf(
  error: unknown,
  command: string,
  env: NodeJS.ProcessEnv,
): ActRefused {
  if (error instanceof ActRefused) return error;
  // Its message may quote a manifest, and may name a folder.
  const at = { typed: "", folder: "", home: ofsHome(env) };
  if (error instanceof PluginError)
    return new ActRefused(422, sayTyped(plain(error.message), at), command);
  return new ActRefused(
    500,
    "the plugin could not be changed; the command says why in a terminal",
    command,
  );
}

/** The factory of `body`, and whether the plugin, which must be installed, is enabled for it. */
function placeOf(
  body: PluginDisableBody,
  command: string,
  env: NodeJS.ProcessEnv,
) {
  const factory = readConfig(env).factories.find(
    ({ id }) => id === body.factory,
  );
  if (factory === undefined)
    throw new ActRefused(404, "no such factory", command);
  readPlugin(body.plugin, env);
  const on = bindingsOf(body.plugin, env).some(
    (bound) => bound.factory.id === factory.id,
  );
  return { factory, on };
}

/** Disables a plugin for a factory: it is started for it no more. What it recorded is kept. */
export async function disableFor(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: PluginDisableBody,
): Promise<SettingChanged> {
  const command = commandOf("disable", body);
  if (acts.kind !== "person")
    throw new ActRefused(403, PERSON_ONLY("disable a plugin", acts), command);
  try {
    const { factory, on } = placeOf(body, command, env);
    if (!on) return { changed: false };
    await recorded(
      env,
      acts.name,
      {
        setting: "plugin",
        factory: factory.id,
        plugin: body.plugin,
        from: "enabled",
        to: "disabled",
      },
      () => disablePlugin(body.plugin, factory.id, env),
    );
    return { changed: true };
  } catch (error) {
    throw refusalOf(error, command, env);
  }
}

/**
 * Enables a plugin for a factory with all it asks for, and lets a paused one go on. One that is
 * enabled already is enabled again, which grants what it asks for by now.
 */
export async function enableFor(
  env: NodeJS.ProcessEnv,
  acts: Acts,
  body: PluginEnableBody,
): Promise<SettingChanged> {
  const command = commandOf("enable", body);
  if (acts.kind !== "person")
    throw new ActRefused(403, PERSON_ONLY("enable a plugin", acts), command);
  try {
    const { factory, on } = placeOf(body, command, env);
    if (!asksAsShown(body, env))
      throw new ActRefused(
        409,
        "the plugin asks for something else than this page showed; look at what it asks for now, and enable it again",
        command,
      );
    await recorded(
      env,
      acts.name,
      {
        setting: "plugin",
        factory: factory.id,
        plugin: body.plugin,
        from: on ? "enabled" : "disabled",
        to: "enabled",
      },
      () => {
        enablePlugin(body.plugin, factory, env);
        resumeDelivery(factory.id, body.plugin, env);
      },
    );
    return { changed: true };
  } catch (error) {
    throw refusalOf(error, command, env);
  }
}
