/**
 * What is installed on this machine, under `$OFS_HOME/plugins` (docs/plugins.md):
 *
 *   installed/<id>/record.json, installed/<id>/package/   the plugin; a link has only the record
 *   enabled/<id>/<factory id>.json                        one factory a person enabled it for
 *   runs/<id>/<factory id>.json                           what it registered last, and its last error
 *   settings/<id>/<factory id>/                           what a person set for it (settings-store.ts)
 *   staging/                                              a plugin half installed or half removed
 *
 * A plugin's folder appears and disappears by one rename, and every other file is written whole,
 * so a command that is stopped halfway leaves the state before or after it, or an installed
 * plugin that is no longer enabled everywhere it was.
 */
import { randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { z } from "zod";
import { ofsHome } from "../exec/home.js";
import { declarationsSchema } from "./declarations.js";
import { messageOf, PluginError } from "./errors.js";
import {
  isPluginId,
  manifestSchema,
  problemsText,
  readPackage,
  type PluginPackage,
} from "./manifest.js";
import { copyPackage, packageDigest } from "./package-files.js";
import type { Supplied } from "./settings.js";
import {
  PERMISSIONS,
  type Declarations,
  type FactoryIdentity,
} from "./protocol.js";
import { subscribedKey } from "./subscription.js";
import { unpackTarball } from "./tarball.js";

const recordSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("installed"),
    manifest: manifestSchema,
    digest: z.string(),
    at: z.string(),
  }),
  z.object({
    kind: z.literal("link"),
    manifest: manifestSchema,
    path: z.string(),
    at: z.string(),
  }),
]);

/** One plugin on this machine: a copy of its package, or a link to a folder under development. */
export type PluginRecord = z.infer<typeof recordSchema>;

const bindingSchema = z.object({
  factory: z.object({ id: z.string(), name: z.string() }),
  /** What the person granted by enabling it. */
  permissions: z.array(z.enum(PERMISSIONS)),
  /** The events it subscribed to then, each as `type@version`. */
  events: z.array(z.string()).default([]),
  /** The names of the credentials it asked for then. */
  credentials: z.array(z.string()).default([]),
  at: z.string(),
});

export type PluginBinding = z.infer<typeof bindingSchema>;

const lastRunSchema = z.object({
  at: z.string(),
  startMs: z.number().exactOptional(),
  registered: declarationsSchema.exactOptional(),
  lastError: z.object({ at: z.string(), message: z.string() }).exactOptional(),
});

/** What the host keeps of a plugin's starts for one factory. */
export type LastRun = z.infer<typeof lastRunSchema>;

const STALE_MS = 60 * 60 * 1000;

const storeRoot = (env: NodeJS.ProcessEnv) => join(ofsHome(env), "plugins");

/** `$OFS_HOME/plugins/<area>/<id>`. Refuses an id that could name another folder. */
export function placeOf(
  env: NodeJS.ProcessEnv,
  area: "installed" | "enabled" | "runs" | "settings",
  id: string,
): string {
  if (!isPluginId(id))
    throw new PluginError(`${JSON.stringify(id)} is not a plugin id`);
  return join(storeRoot(env), area, id);
}

/** Writes the file beside its place and moves it there, so that it is never there by half. */
export function writeWhole(
  file: string,
  value: PluginRecord | PluginBinding | LastRun | Supplied,
): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`);
    renameSync(tmp, file);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

function readWhole<S extends z.ZodType>(file: string, schema: S): z.output<S> {
  let given: unknown;
  try {
    given = JSON.parse(readFileSync(file, "utf8"));
  } catch (error) {
    throw new PluginError(`cannot read ${file}: ${messageOf(error)}`);
  }
  const read = schema.safeParse(given);
  if (!read.success)
    throw new PluginError(
      `${file} is damaged (${problemsText(read.error)}); uninstall the plugin and install it again`,
    );
  return read.data;
}

const namesIn = (folder: string): string[] =>
  existsSync(folder) ? readdirSync(folder).toSorted() : [];

// ---------------------------------------------------------------------------
// Reading
// ---------------------------------------------------------------------------

function installedIds(env: NodeJS.ProcessEnv): string[] {
  return namesIn(join(storeRoot(env), "installed")).filter(isPluginId);
}

function refuseUnknown(env: NodeJS.ProcessEnv, id: string): void {
  if (existsSync(placeOf(env, "installed", id))) return;
  const ids = installedIds(env);
  throw new PluginError(
    `no plugin with the id ${id} is installed; ${ids.length === 0 ? "none is" : `installed: ${ids.join(", ")}`}`,
  );
}

export function readPlugin(id: string, env: NodeJS.ProcessEnv): PluginRecord {
  refuseUnknown(env, id);
  const file = join(placeOf(env, "installed", id), "record.json");
  return readWhole(file, recordSchema);
}

/** Every plugin on this machine, by id. */
export function listPlugins(env: NodeJS.ProcessEnv): PluginRecord[] {
  return installedIds(env).map((id) => readPlugin(id, env));
}

/** The package as it is now, or why it may not be started. */
export type PackageState =
  | { readonly ok: true; readonly package: PluginPackage }
  | {
      readonly ok: false;
      readonly problem: string;
      /** The files are not the ones that were installed. */
      readonly changed: boolean;
    };

/** Reads the package a record stands for: a copy must have its digest, a link its id. */
export function packageState(
  record: PluginRecord,
  env: NodeJS.ProcessEnv,
): PackageState {
  const { id } = record.manifest;
  const again = `run: ofs plugin uninstall ${id}, and install it again`;
  try {
    if (record.kind === "link") {
      const now = readPackage(record.path);
      if (now.manifest.id === id) return { ok: true, package: now };
      const problem = `the linked folder now holds the plugin ${now.manifest.id}; ${again}`;
      return { ok: false, problem, changed: false };
    }
    const root = join(placeOf(env, "installed", id), "package");
    if (packageDigest(root) === record.digest)
      return { ok: true, package: readPackage(root) };
  } catch (error) {
    const problem = messageOf(error);
    return { ok: false, problem, changed: record.kind === "installed" };
  }
  const problem = `the files have changed since they were installed; ${again}`;
  return { ok: false, problem, changed: true };
}

// ---------------------------------------------------------------------------
// Installing, linking, uninstalling
// ---------------------------------------------------------------------------

/** A new staging folder. Those a stopped command left more than an hour ago are removed. */
function newStage(env: NodeJS.ProcessEnv): string {
  const staging = join(storeRoot(env), "staging");
  for (const name of namesIn(staging)) {
    const old = join(staging, name);
    const made = statSync(old, { throwIfNoEntry: false })?.mtimeMs;
    if (made !== undefined && Date.now() - made > STALE_MS)
      rmSync(old, { recursive: true, force: true });
  }
  const stage = join(staging, randomUUID());
  mkdirSync(stage, { recursive: true });
  return stage;
}

function refuseDuplicate(env: NodeJS.ProcessEnv, id: string): void {
  if (existsSync(placeOf(env, "installed", id)))
    throw new PluginError(
      `id: a plugin with the id ${id} is installed already; remove it first with: ofs plugin uninstall ${id}`,
    );
}

/** Puts a staged plugin in place, unless another command has put one there meanwhile. */
function putInPlace(
  env: NodeJS.ProcessEnv,
  stage: string,
  record: PluginRecord,
): void {
  const { id } = record.manifest;
  writeWhole(join(stage, "record.json"), record);
  const place = placeOf(env, "installed", id);
  mkdirSync(dirname(place), { recursive: true });
  try {
    renameSync(stage, place);
  } catch (error) {
    refuseDuplicate(env, id);
    throw error;
  }
}

/** Installs a copy of the package at `source`, a folder or a tarball. Runs nothing of it. */
export function installPlugin(
  source: string,
  env: NodeJS.ProcessEnv,
): PluginRecord {
  const found = statSync(source, { throwIfNoEntry: false });
  if (found === undefined)
    throw new PluginError(
      `there is no folder or tarball at ${source}; nothing is fetched from a registry, so name the plugin's folder or a tarball of it`,
    );
  const folder = found.isDirectory();
  // Before a folder is copied: it may be the wrong one, and large.
  if (folder) refuseDuplicate(env, readPackage(source).manifest.id);
  const stage = newStage(env);
  try {
    const copy = join(stage, "package");
    mkdirSync(copy);
    if (folder) copyPackage(source, copy);
    else unpackTarball(source, copy);
    const { manifest } = readPackage(copy);
    refuseDuplicate(env, manifest.id);
    const record: PluginRecord = {
      kind: "installed",
      manifest,
      digest: packageDigest(copy),
      at: new Date().toISOString(),
    };
    putInPlace(env, stage, record);
    return record;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

/** Links the folder at `source`: it is read anew at every start, whatever it then holds. */
export function linkPlugin(
  source: string,
  env: NodeJS.ProcessEnv,
): PluginRecord {
  if (statSync(source, { throwIfNoEntry: false })?.isDirectory() !== true)
    throw new PluginError(`there is no folder at ${source}`);
  const path = realpathSync.native(source);
  const { manifest } = readPackage(path);
  refuseDuplicate(env, manifest.id);
  const stage = newStage(env);
  try {
    const record: PluginRecord = {
      kind: "link",
      manifest,
      path,
      at: new Date().toISOString(),
    };
    putInPlace(env, stage, record);
    return record;
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

/** How `uninstallPlugin` moves the plugin's folder away, and how long it tries (tests set both). */
export interface RemoveOptions {
  readonly rename?: (from: string, to: string) => void;
  readonly waitMs?: number;
}

/** What Windows answers when a folder is renamed while a process started in it still runs. */
const IN_USE: readonly string[] = ["EPERM", "EBUSY", "EACCES"];
const codeOf = (error: unknown): string =>
  error instanceof Error && "code" in error ? String(error.code) : "";

/**
 * Moves the plugin's folder away. A plugin that runs for a delivery or a job holds its folder on
 * Windows; it is disabled by now and ends with that, so the move is tried again for a while.
 */
async function moveAway(
  id: string,
  [from, to]: [string, string],
  { rename = renameSync, waitMs = 20_000 }: RemoveOptions,
): Promise<void> {
  const until = Date.now() + waitMs;
  for (let pause = 50; ; pause = Math.min(pause * 2, 500)) {
    try {
      rename(from, to);
      return;
    } catch (error) {
      if (!IN_USE.includes(codeOf(error))) throw error;
      if (Date.now() + pause > until)
        throw new PluginError(
          `cannot remove ${id}: its folder is in use (${codeOf(error)}), most likely because the plugin is still running for a delivery or a job; it is disabled everywhere now and is not started again, so run this once more in a few seconds: ofs plugin uninstall ${id}`,
        );
      await new Promise((resolve) => setTimeout(resolve, pause));
    }
  }
}

/** Disables the plugin everywhere and then removes it. Touches nothing outside the store. */
export async function uninstallPlugin(
  id: string,
  env: NodeJS.ProcessEnv,
  options: RemoveOptions = {},
): Promise<void> {
  refuseUnknown(env, id);
  rmSync(placeOf(env, "enabled", id), { recursive: true, force: true });
  rmSync(placeOf(env, "runs", id), { recursive: true, force: true });
  const stage = newStage(env);
  try {
    const place = placeOf(env, "installed", id);
    await moveAway(id, [place, join(stage, "removed")], options);
  } finally {
    rmSync(stage, { recursive: true, force: true, maxRetries: 5 });
  }
}

// ---------------------------------------------------------------------------
// Factories
// ---------------------------------------------------------------------------

const factoryFile = (folder: string, factory: string) =>
  join(folder, `${factory}.json`);

/** Enables the plugin for a factory with every permission it asks for now. */
export function enablePlugin(
  id: string,
  factory: FactoryIdentity,
  env: NodeJS.ProcessEnv,
): PluginBinding {
  const state = packageState(readPlugin(id, env), env);
  if (!state.ok) throw new PluginError(`cannot enable ${id}: ${state.problem}`);
  const binding: PluginBinding = {
    factory: { id: factory.id, name: factory.name },
    permissions: state.package.manifest.permissions,
    events: state.package.manifest.events.map(subscribedKey),
    credentials: (state.package.manifest.credentials ?? []).map(
      ({ name }) => name,
    ),
    at: new Date().toISOString(),
  };
  writeWhole(factoryFile(placeOf(env, "enabled", id), factory.id), binding);
  return binding;
}

/** The factories the plugin is enabled for, by id. */
export function bindingsOf(
  id: string,
  env: NodeJS.ProcessEnv,
): PluginBinding[] {
  const folder = placeOf(env, "enabled", id);
  return namesIn(folder)
    .filter((name) => name.endsWith(".json"))
    .map((name) => readWhole(join(folder, name), bindingSchema));
}

/** Unbinds the plugin from the factory with this id, and forgets what it registered for it. */
export function disablePlugin(
  id: string,
  factory: string,
  env: NodeJS.ProcessEnv,
): void {
  rmSync(factoryFile(placeOf(env, "enabled", id), factory), { force: true });
  rmSync(factoryFile(placeOf(env, "runs", id), factory), { force: true });
}

export function readLastRun(
  id: string,
  factory: string,
  env: NodeJS.ProcessEnv,
): LastRun | undefined {
  const file = factoryFile(placeOf(env, "runs", id), factory);
  return existsSync(file) ? readWhole(file, lastRunSchema) : undefined;
}

/** Keeps what a start gave, unless the plugin was disabled while it ran. */
export function writeLastRun(
  id: string,
  factory: string,
  run: LastRun,
  env: NodeJS.ProcessEnv,
): void {
  if (!existsSync(factoryFile(placeOf(env, "enabled", id), factory))) return;
  writeWhole(factoryFile(placeOf(env, "runs", id), factory), run);
}

/** What a plugin declared, as it is kept of a start; `measures` only for one that sent the field. */
export const registeredOf = ({
  events,
  jobs,
  views,
  measures,
}: Declarations): NonNullable<LastRun["registered"]> => ({
  events: [...events],
  jobs: [...jobs],
  views: [...views],
  ...(measures !== undefined && { measures }),
});

/**
 * Keeps what a plugin declared in a start for a delivery or a job, beside what `doctor` kept of its last
 * start; nothing is written when it declares what it did before.
 */
export function keepDeclared(
  id: string,
  factory: string,
  declared: Declarations,
  env: NodeJS.ProcessEnv,
): void {
  const before = readLastRun(id, factory, env);
  const registered = registeredOf(declared);
  if (JSON.stringify(before?.registered) === JSON.stringify(registered)) return;
  const at = before?.at ?? new Date().toISOString();
  writeLastRun(id, factory, { ...before, at, registered }, env);
}
