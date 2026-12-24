/**
 * Delivering a factory's published events to the plugins that subscribed to them
 * (docs/plugins.md, "Deliveries"), and running their jobs that are due (`jobs.ts`). It follows the
 * log and is called by the runner between its looks, never by a task: an event is read after it
 * was committed, and a task waits for nothing here.
 *
 * For each plugin the host keeps a cursor in the extension store. A pass reads what lies after it,
 * starts the plugin, hands it the events in the order of the log, some at a time, and moves the
 * cursor when the plugin has answered and its records are stored, in one step. So an event is
 * delivered at least once, and again after anything that went wrong before that step. An event
 * that cannot be published is left out, and counted as skipped in the step that passes it.
 */
import { setImmediate } from "node:timers/promises";
import { z } from "zod";
import type { RegisteredFactory } from "../registry/config.js";
import { readDue } from "./deliverable.js";
import { notStarted } from "./doctor.js";
import { messageOf, plain, PluginError } from "./errors.js";
import { ExtensionStore } from "./extension-store.js";
import { JobError, nextJobAt, runJobs } from "./jobs.js";
import {
  PassProcess,
  type DeliverOptions,
  type Pass,
  type Startable,
} from "./pass.js";
import { checkAnswer } from "./records.js";
import {
  missingOf,
  missingText,
  suppliedTo,
  valuesOf,
} from "./settings-store.js";
import {
  bindingsOf,
  listPlugins,
  packageState,
  type PluginBinding,
  type PluginRecord,
} from "./store.js";

/** A person has not supplied something the plugin needs. It is not started, and has not failed. */
class NotSupplied extends PluginError {}

/** The plugin as it may be started for this factory; throws a `PluginError` that says why not. */
function startable(
  record: PluginRecord,
  binding: PluginBinding,
  env: NodeJS.ProcessEnv,
): Startable {
  const state = packageState(record, env);
  if (!state.ok) throw new PluginError(`not started: ${state.problem}`);
  const plugin = state.package;
  const refused = notStarted(plugin.manifest, binding, env);
  if (refused !== undefined) throw new PluginError(refused);
  const supplied = suppliedTo(plugin.manifest, binding.factory.id, env);
  const missing = missingOf(supplied);
  if (missing.length > 0) throw new NotSupplied(missingText(missing));
  return { plugin, values: valuesOf(supplied) };
}

/**
 * What lies after the plugin's cursor, at most one batch: the events to deliver, those that cannot
 * be published, and the cursor past them all. Undefined when there is nothing.
 */
function due({ id, factory, store, options }: Pass, types: readonly string[]) {
  const read = { limit: options.rule.batch, types, env: options.env };
  const { cursor: after } = store.delivery(id);
  const entries = readDue(
    factory,
    after === undefined ? read : { ...read, after },
  );
  const last = entries.at(-1);
  if (last === undefined) return undefined;
  return {
    cursor: last.cursor,
    batch: entries.flatMap((e) => ("event" in e ? [e.event] : [])),
    skipped: entries.flatMap((e) => ("skipped" in e ? [e.skipped] : [])),
  };
}

/** Hands the plugin what lies after its cursor, a batch at a time, until nothing is left. */
async function deliverTo(pass: Pass, child: PassProcess): Promise<void> {
  const { id, binding, store, options } = pass;
  const { rule, signal } = options;
  // What was granted says which types to look for.
  const types = binding.events.map((key) => key.replace(/@\d+$/, ""));
  if (types.length === 0) return;
  // Disabled meanwhile: the delivery in flight was its last.
  while (!signal.aborted && pass.enabled()) {
    const next = due(pass, types);
    if (next === undefined) break;
    const { cursor, batch, skipped } = next;
    if (batch.length === 0) {
      store.skip(id, cursor, skipped);
      // Nothing else here waits for anything, and the runner's other work must get its turn.
      await setImmediate();
      continue;
    }
    const { plugin, connection, registered } = await child.open();
    const from = performance.now();
    const answer = await connection.request(
      "events.deliver",
      // As JSON: an optional field that is not set is left out.
      { events: z.array(z.json()).parse(batch) },
      z.json(),
      rule.answerMs,
    );
    const ms = Math.round(performance.now() - from);
    const records = checkAnswer(answer, {
      plugin: plugin.manifest,
      views: registered.views,
      events: batch,
    });
    store.commit(id, { cursor, events: batch.length, ms, skipped }, records);
  }
}

/** Does what is due for the plugin in one process of it: its deliveries, then its jobs. */
async function doDue(pass: Pass): Promise<void> {
  const { signal } = pass.options;
  const child = new PassProcess(pass);
  const end = () => void child.close();
  signal.addEventListener("abort", end);
  try {
    await deliverTo(pass, child);
    await runJobs(pass, child);
    if (signal.aborted) return;
    await child.shutdown();
    // Also when it was started only to learn that it has no job: nothing else would say it works.
    if (child.used) pass.store.recovered(pass.id);
  } finally {
    signal.removeEventListener("abort", end);
    await child.close();
  }
}

/** A plugin that is enabled for a factory. */
interface Target {
  readonly record: PluginRecord;
  readonly binding: PluginBinding;
}

/** The plugins enabled for the factory that subscribed to events or may have jobs. */
export function targetsOf(
  factory: RegisteredFactory,
  env: NodeJS.ProcessEnv,
): Target[] {
  return listPlugins(env).flatMap((record) => {
    const binding = bindingsOf(record.manifest.id, env).find(
      (bound) => bound.factory.id === factory.id,
    );
    if (binding === undefined) return [];
    const { events, permissions } = binding;
    return events.length > 0 || permissions.includes("jobs:sync")
      ? [{ record, binding }]
      : [];
  });
}

/**
 * One plugin's pass, with what goes wrong counted against the plugin and never thrown. Returns
 * when to look again though the log stands still, in milliseconds: the next try after a failure,
 * or the next job.
 */
export async function passFor(
  { record, binding }: Target,
  factory: RegisteredFactory,
  options: DeliverOptions,
): Promise<number | undefined> {
  const { id } = record.manifest;
  const { env, rule, now = Date.now } = options;
  const store = ExtensionStore.open(factory.id, env);
  const pass: Pass = {
    id,
    binding,
    factory,
    store,
    options,
    now,
    enabled: () => bindingsOf(id, env).some((b) => b.factory.id === factory.id),
    startable: () => startable(record, binding, env),
  };
  try {
    const before = store.delivery(id);
    if (before.pausedAt !== undefined) return undefined;
    if ((before.retryAt ?? 0) > now()) return before.retryAt;
    try {
      await doDue(pass);
      return nextJobAt(pass);
    } catch (error) {
      // The runner ended it: nothing the plugin did.
      if (options.signal.aborted) return undefined;
      // Nothing to wait for or to pause: the next look finds what a person has set by then.
      if (error instanceof NotSupplied) return undefined;
      const why = plain(messageOf(error));
      const after =
        error instanceof JobError
          ? store.jobFailed(id, { job: error.job, why }, rule, now())
          : store.failed(id, why, rule, now());
      if (after.pausedAt === undefined) return after.retryAt;
      options.log(
        `plugin ${id} is paused for ${factory.name} after ${after.failures} failures in a row: ${after.lastError ?? ""}; see: ofs plugin doctor ${id}; resume with: ofs plugin enable ${id} --factory ${factory.id}`,
      );
      return undefined;
    }
  } finally {
    store.close();
  }
}

/** Does what is due for every plugin enabled for the factory, each by itself, and waits for all. */
export async function deliverPending(
  factory: RegisteredFactory,
  options: DeliverOptions,
): Promise<void> {
  await Promise.all(
    targetsOf(factory, options.env).map((target) =>
      passFor(target, factory, options),
    ),
  );
}
