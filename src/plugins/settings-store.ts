/**
 * What a person supplied for a plugin and a factory (docs/plugins.md, "Settings" and "Credentials"):
 *
 *   $OFS_HOME/plugins/settings/<plugin id>/<factory id>/set-<name>.json
 *
 * One file for each name, written whole, so two commands at once lose nothing of each other. It
 * holds the value of a setting, or where a credential comes from; never a credential's value.
 */
import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { plain, PluginError } from "./errors.js";
import type { PluginManifest } from "./manifest.js";
import type { SettingValue } from "./protocol.js";
import {
  misfit,
  nameSchema,
  suppliedSchema,
  typedValue,
  type Credential,
  type Setting,
  type Source,
  type Supplied,
} from "./settings.js";
import { packageState, placeOf, readPlugin, writeWhole } from "./store.js";

/** One plugin and one factory. */
export interface Place {
  readonly plugin: string;
  readonly factory: string;
}

const fileOf = ({ plugin, factory }: Place, name: string, env: Env) =>
  join(placeOf(env, "settings", plugin), factory, `set-${name}.json`);

type Env = NodeJS.ProcessEnv;

/** A setting as it stands: its value, where that is from, and why the plugin cannot start with it. */
export interface SettingState {
  readonly setting: Setting;
  readonly from: "set" | "default" | "none";
  readonly value?: SettingValue;
  readonly problem?: string;
}

/** A credential as it stands: where its value comes from, or why the plugin cannot start. */
export interface CredentialState {
  readonly credential: Credential;
  readonly source?: Source;
  readonly problem?: string;
}

/** Everything a manifest declares that a person supplies, as it stands for one factory. */
export interface SuppliedState {
  readonly place: Place;
  readonly settings: readonly SettingState[];
  readonly credentials: readonly CredentialState[];
}

/** What is kept under a name; `damaged` for a file that cannot be read, which `set` replaces. */
function keptAt(file: string): Supplied | "damaged" | undefined {
  if (!existsSync(file)) return undefined;
  try {
    return suppliedSchema.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return "damaged";
  }
}

const DAMAGED = "was set, and what is kept of that cannot be read";

function settingState(
  setting: Setting,
  kept: ReturnType<typeof keptAt>,
): SettingState {
  if (kept === "damaged") return { setting, from: "none", problem: DAMAGED };
  // Under the same name an earlier version of the plugin may have had a credential.
  if (kept !== undefined && "value" in kept) {
    const { value } = kept;
    const why = misfit(setting, value);
    const state = { setting, from: "set", value } as const;
    return why === undefined
      ? state
      : { ...state, problem: `has a value that no longer fits: it ${why}` };
  }
  if (setting.default !== undefined)
    return { setting, from: "default", value: setting.default };
  return setting.required === true
    ? { setting, from: "none", problem: "has no value" }
    : { setting, from: "none" };
}

function credentialState(
  credential: Credential,
  kept: ReturnType<typeof keptAt>,
): CredentialState {
  if (kept === "damaged") return { credential, problem: DAMAGED };
  return kept !== undefined && "source" in kept
    ? { credential, source: kept.source }
    : { credential, problem: "has no source" };
}

export function suppliedTo(
  { id, settings = [], credentials = [] }: PluginManifest,
  factory: string,
  env: Env,
): SuppliedState {
  const place = { plugin: id, factory };
  const kept = (name: string) => keptAt(fileOf(place, name, env));
  return {
    place,
    settings: settings.map((one) => settingState(one, kept(one.name))),
    credentials: credentials.map((one) => credentialState(one, kept(one.name))),
  };
}

/** Something without which the plugin is not started, and the command that supplies it. */
export interface Missing {
  readonly kind: "setting" | "credential";
  readonly name: string;
  readonly why: string;
  readonly command: string;
}

export function missingOf({
  place,
  settings,
  credentials,
}: SuppliedState): Missing[] {
  const command = (name: string, what: string) =>
    `ofs plugin set ${place.plugin} ${name} ${what} --factory ${place.factory}`;
  return [
    ...settings.flatMap(({ setting: { name, label }, problem }) =>
      problem === undefined
        ? []
        : [
            {
              kind: "setting" as const,
              name,
              why: `the setting ${name} (${label}) ${problem}`,
              command: command(name, "<value>"),
            },
          ],
    ),
    ...credentials.flatMap(({ credential: { name, label }, problem }) =>
      problem === undefined
        ? []
        : [
            {
              kind: "credential" as const,
              name,
              why: `the credential ${name} (${label}) ${problem}`,
              command: command(name, "--from-env <variable>"),
            },
          ],
    ),
  ];
}

export const missingText = (missing: readonly Missing[]): string =>
  `not started: ${missing.map(({ why, command }) => `${why}; set it with: ${command}`).join("; ")}`;

/** What a plugin is started with: the values of its settings, and the sources of its credentials. */
export interface Values {
  readonly settings: Readonly<Record<string, SettingValue>>;
  readonly sources: Readonly<Record<string, Source>>;
}

export const valuesOf = (state: SuppliedState): Values => ({
  settings: Object.fromEntries(
    state.settings.flatMap(({ setting, value }) =>
      value === undefined ? [] : [[setting.name, value]],
    ),
  ),
  sources: Object.fromEntries(
    state.credentials.flatMap(({ credential, source }) =>
      source === undefined ? [] : [[credential.name, source]],
    ),
  ),
});

/** The manifest a person sets something for: that of a link as its folder has it now. */
export function manifestNow(id: string, env: Env): PluginManifest {
  const record = readPlugin(id, env);
  if (record.kind === "installed") return record.manifest;
  const state = packageState(record, env);
  if (!state.ok)
    throw new PluginError(`cannot read the plugin ${id}: ${state.problem}`);
  return state.package.manifest;
}

/** What a person gave the command: a value, or one of the two sources. */
export interface Given {
  readonly value?: string | undefined;
  readonly fromEnv?: string | undefined;
  readonly fromCommand?: string | undefined;
}

const MOST_COMMAND_CHARS = 2000;

function sourceOf(name: string, { value, fromEnv, fromCommand }: Given) {
  // The value is not repeated: it may be the credential itself.
  if (value !== undefined)
    throw new PluginError(
      `${name} is a credential, and ofs keeps the value of none; nothing was kept; say where it comes from, with --from-env <variable> or --from-command <command>`,
    );
  if ((fromEnv === undefined) === (fromCommand === undefined))
    throw new PluginError(
      `${name} is a credential: say where it comes from, with either --from-env <variable> or --from-command <command>`,
    );
  if (fromEnv !== undefined) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(fromEnv))
      throw new PluginError(
        "--from-env takes the name of a variable: letters, digits and underscores",
      );
    return { env: fromEnv };
  }
  const command = fromCommand ?? "";
  if (
    command.trim() === "" ||
    plain(command) !== command ||
    command.length > MOST_COMMAND_CHARS
  )
    throw new PluginError(
      `--from-command takes a command on one line, of at most ${MOST_COMMAND_CHARS} characters`,
    );
  return { command };
}

function settingOf(setting: Setting, { value, fromEnv, fromCommand }: Given) {
  const { name } = setting;
  if (fromEnv !== undefined || fromCommand !== undefined)
    throw new PluginError(
      `${name} is a setting and no credential: give its value`,
    );
  if (value === undefined)
    throw new PluginError(`${name} needs a value; to take one back: unset`);
  const typed = typedValue(setting, value);
  const why = misfit(setting, typed);
  if (why !== undefined)
    throw new PluginError(
      `${name}: ${JSON.stringify(value)} ${why}; nothing was changed`,
    );
  return typed;
}

/** Keeps what a person gave for one name of the plugin's; refuses it, and changes nothing, when it does not fit. */
export function supply(
  manifest: PluginManifest,
  { factory, name }: { factory: string; name: string },
  given: Given,
  env: Env,
): Supplied {
  const { id, settings = [], credentials = [] } = manifest;
  const setting = settings.find((one) => one.name === name);
  const credential = credentials.find((one) => one.name === name);
  if (setting === undefined && credential === undefined) {
    const names = [...settings, ...credentials].map((one) => one.name);
    throw new PluginError(
      `${id} declares no setting and no credential with the name ${JSON.stringify(name)}; ${names.length === 0 ? "it declares none" : `it declares: ${names.join(", ")}`}`,
    );
  }
  const at = new Date().toISOString();
  const kept: Supplied =
    setting === undefined
      ? { source: sourceOf(name, given), at }
      : { value: settingOf(setting, given), at };
  writeWhole(fileOf({ plugin: id, factory }, name, env), kept);
  return kept;
}

/** Takes back what was set under a name, also one the plugin declares no more. Says whether there was any. */
export function unsupply(place: Place, name: string, env: Env): boolean {
  if (!nameSchema.safeParse(name).success)
    throw new PluginError(`${JSON.stringify(name)} is no name of a setting`);
  const file = fileOf(place, name, env);
  const there = existsSync(file);
  rmSync(file, { force: true });
  return there;
}

/** Forgets what was set for the plugin, for every factory. Says whether there was any. */
export function purgeSupplied(id: string, env: Env): boolean {
  const folder = placeOf(env, "settings", id);
  const there = existsSync(folder);
  rmSync(folder, { recursive: true, force: true });
  return there;
}
