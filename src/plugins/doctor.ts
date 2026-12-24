/** `ofs plugin doctor`: starts each enabled plugin once for each of its factories, and says how it went. */
import { readConfig } from "../registry/config.js";
import { PLUGIN_LIMITS, type PluginLimits } from "./connection.js";
import { countDue } from "./deliverable.js";
import { readDelivery, type DeliveryState } from "./extension-store.js";
import { jobReports, type JobReport } from "./job-schedule.js";
import type { PluginManifest } from "./manifest.js";
import type { Declarations, FactoryIdentity } from "./protocol.js";
import { runPlugin, type PluginRun } from "./run.js";
import {
  missingOf,
  missingText,
  suppliedTo,
  valuesOf,
  type Missing,
} from "./settings-store.js";
import { subscribedKey } from "./subscription.js";
import {
  bindingsOf,
  listPlugins,
  packageState,
  readLastRun,
  readPlugin,
  writeLastRun,
  type LastRun,
  type PackageState,
  type PluginBinding,
  type PluginRecord,
} from "./store.js";

interface FactoryReport {
  readonly factory: FactoryIdentity;
  readonly ok: boolean;
  readonly startMs?: number;
  readonly registered?: Declarations;
  /** Why this start failed. */
  readonly error?: string;
  /** With an error: the end of the plugin's standard error. */
  readonly diagnostics?: string;
  /** What a person has to supply before it is started. */
  readonly missing?: readonly Missing[];
  /** The newest failure on record, this start's or an earlier one's. */
  readonly lastError?: { readonly at: string; readonly message: string };
  /**
   * How deliveries of events to it stand, once one was tried, and how often it failed since it last
   * worked, jobs included. A paused plugin counts as failed; skipped events are a warning and do not.
   */
  readonly delivery?: DeliveryState;
  /** Its jobs: when each last ran, how it ended and when it is due. This start ran none of them. */
  readonly jobs?: readonly JobReport[];
  /**
   * Events it subscribed to that can be delivered and are not yet, without those that will be
   * skipped; `WAITING_SHOWN` stands for that many or more.
   */
  readonly waiting?: number;
}

/** The most waiting events that are counted. */
export const WAITING_SHOWN = 1000;

/** What the extension store and the log say of deliveries to the plugin for this factory. */
function deliveryOf(
  { id, events }: PluginManifest,
  factory: FactoryIdentity,
  env: NodeJS.ProcessEnv,
): Pick<FactoryReport, "delivery" | "waiting"> {
  const registered = readConfig(env).factories.find((f) => f.id === factory.id);
  if (registered === undefined) return {};
  const delivery = readDelivery(factory.id, id, env);
  // It is delivered nothing; a job of it may have failed all the same.
  if (events.length === 0)
    return delivery === undefined || delivery.failures === 0
      ? {}
      : { delivery };
  const read = {
    limit: WAITING_SHOWN,
    types: events.map((event) => event.type),
    env,
  };
  const after = delivery?.cursor;
  try {
    const waiting = countDue(
      registered,
      after === undefined ? read : { ...read, after },
    );
    return delivery === undefined ? { waiting } : { delivery, waiting };
  } catch {
    // The log cannot be read; the delivery's own error says so.
    return delivery === undefined ? {} : { delivery };
  }
}

export interface PluginReport {
  readonly id: string;
  readonly version: string;
  readonly kind: PluginRecord["kind"];
  /** The folder of a link. */
  readonly path?: string;
  /** Of an installed copy: whether its files are the ones that were installed. */
  readonly digest?: "matches" | "differs";
  /** Why the package may not be started. */
  readonly problem?: string;
  /** What its manifest subscribes to now. */
  readonly events: PluginManifest["events"];
  /** False when the plugin failed for a factory it is enabled for. */
  readonly ok: boolean;
  readonly factories: readonly FactoryReport[];
}

interface DoctorOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly limits?: PluginLimits | undefined;
}

interface Settings {
  readonly env: NodeJS.ProcessEnv;
  readonly limits: PluginLimits;
}

/** Why the plugin may not be started for this factory, though a person enabled it once. */
export function notStarted(
  { id, permissions, events, credentials = [] }: PluginManifest,
  binding: PluginBinding,
  env: NodeJS.ProcessEnv,
): string | undefined {
  const { factory } = binding;
  if (!readConfig(env).factories.some((f) => f.id === factory.id))
    return `not started: the factory is not registered on this machine; run: ofs plugin disable ${id} --factory ${factory.id}`;
  const more = permissions.filter((p) => !binding.permissions.includes(p));
  if (more.length > 0)
    return `not started: it now asks for ${more.join(", ")}, which it did not when it was enabled; to grant that, run: ofs plugin enable ${id} --factory ${factory.id}`;
  const added = events
    .map(subscribedKey)
    .filter((event) => !binding.events.includes(event));
  if (added.length > 0)
    return `not started: it now subscribes to ${added.join(", ")}, which it did not when it was enabled; to grant that, run: ofs plugin enable ${id} --factory ${factory.id}`;
  const wanted = credentials
    .map(({ name }) => name)
    .filter((name) => !binding.credentials.includes(name));
  if (wanted.length > 0)
    return `not started: it now asks for the credential ${wanted.join(", ")}, which it did not when it was enabled; to grant that, run: ofs plugin enable ${id} --factory ${factory.id}`;
  return undefined;
}

/**
 * Keeps the outcome beside the binding. What it registered last stays on record when a start
 * fails, and its last error when one works.
 */
function keep(
  id: string,
  factory: string,
  run: PluginRun,
  env: NodeJS.ProcessEnv,
): LastRun {
  const at = new Date().toISOString();
  const last: LastRun = { ...readLastRun(id, factory, env), at };
  if (run.error !== undefined) last.lastError = { at, message: run.error };
  else {
    if (run.startMs !== undefined) last.startMs = run.startMs;
    if (run.registered !== undefined)
      last.registered = {
        events: [...run.registered.events],
        jobs: [...run.registered.jobs],
        views: [...run.registered.views],
      };
  }
  writeLastRun(id, factory, last, env);
  return last;
}

async function start(
  state: PackageState,
  binding: PluginBinding,
  { env, limits }: Settings,
): Promise<PluginRun & Pick<FactoryReport, "missing">> {
  if (!state.ok) return { error: `not started: ${state.problem}` };
  const { manifest } = state.package;
  const refused = notStarted(manifest, binding, env);
  if (refused !== undefined) return { error: refused };
  const supplied = suppliedTo(manifest, binding.factory.id, env);
  const missing = missingOf(supplied);
  if (missing.length > 0) return { error: missingText(missing), missing };
  // Its credentials are read for a delivery or a job only, and this is neither.
  const { settings } = valuesOf(supplied);
  return runPlugin(state.package, binding.factory, { env, limits, settings });
}

async function checkPlugin(
  record: PluginRecord,
  settings: Settings,
): Promise<PluginReport> {
  const { env } = settings;
  const { id } = record.manifest;
  const state = packageState(record, env);
  const factories: FactoryReport[] = [];
  // One after the other: the time a start takes is part of the report.
  for (const binding of bindingsOf(id, env)) {
    const { factory } = binding;
    const run = await start(state, binding, settings);
    const { lastError } = keep(id, factory.id, run, env);
    const deliveries = deliveryOf(record.manifest, factory, env);
    const ok =
      run.error === undefined && deliveries.delivery?.pausedAt === undefined;
    const jobs = jobReports(id, binding, env);
    const about = { factory, ok, ...run, ...deliveries };
    const report = jobs.length === 0 ? about : { ...about, jobs };
    factories.push(lastError === undefined ? report : { ...report, lastError });
  }
  const { version, events } = state.ok
    ? state.package.manifest
    : record.manifest;
  const ok = factories.every((factory) => factory.ok);
  const about = { id, version, kind: record.kind, events, ok, factories };
  const shown = state.ok ? about : { ...about, problem: state.problem };
  if (record.kind === "link") return { ...shown, path: record.path };
  const changed = !state.ok && state.changed;
  return { ...shown, digest: changed ? "differs" : "matches" };
}

/** The report of one plugin, or of every one on this machine. */
export async function checkPlugins(
  id: string | undefined,
  { env, limits = PLUGIN_LIMITS }: DoctorOptions,
): Promise<PluginReport[]> {
  const records = id === undefined ? listPlugins(env) : [readPlugin(id, env)];
  const reports: PluginReport[] = [];
  for (const record of records)
    reports.push(await checkPlugin(record, { env, limits }));
  return reports;
}
