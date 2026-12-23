/**
 * Delivering a factory's published events to the plugins that subscribed to them
 * (docs/plugins.md, "Deliveries"). It follows the log and is called by the runner between its
 * looks, never by a task: an event is read after it was committed, and a task waits for nothing
 * here.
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
import type { PluginConnection, PluginLimits } from "./connection.js";
import { readDue } from "./deliverable.js";
import { notStarted } from "./doctor.js";
import { messageOf, plain, PluginError } from "./errors.js";
import { ExtensionStore, type DeliveryRule } from "./extension-store.js";
import type { PluginPackage } from "./manifest.js";
import type { Declarations } from "./protocol.js";
import { checkAnswer } from "./records.js";
import { openPlugin } from "./run.js";
import {
  bindingsOf,
  keepDeclared,
  listPlugins,
  packageState,
  type PluginBinding,
  type PluginRecord,
} from "./store.js";

export interface DeliverOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly limits: PluginLimits;
  readonly rule: DeliveryRule;
  /** Aborted when the runner ends: plugins are ended, and what they had not answered stays due. */
  readonly signal: AbortSignal;
  /** One line when a plugin is paused. */
  readonly log: (line: string) => void;
}

/** The plugin as it may be started for this factory; throws a `PluginError` that says why not. */
function startable(
  record: PluginRecord,
  binding: PluginBinding,
  env: NodeJS.ProcessEnv,
): PluginPackage {
  const state = packageState(record, env);
  if (!state.ok) throw new PluginError(`not started: ${state.problem}`);
  const refused = notStarted(state.package.manifest, binding, env);
  if (refused !== undefined) throw new PluginError(refused);
  return state.package;
}

/** What one pass for one plugin needs. */
interface Pass {
  readonly id: string;
  /** The types it is delivered. */
  readonly types: readonly string[];
  readonly factory: RegisteredFactory;
  readonly store: ExtensionStore;
  readonly options: DeliverOptions;
  /** Whether a person's binding for the factory is still there. */
  enabled(): boolean;
  /** The package, read and checked; throws when the plugin may not be started. */
  package(): PluginPackage;
}

/**
 * What lies after the plugin's cursor, at most one batch: the events to deliver, those that cannot
 * be published, and the cursor past them all. Undefined when there is nothing.
 */
function due({ id, types, factory, store, options }: Pass) {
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
async function deliverTo(pass: Pass): Promise<void> {
  const { id, factory, store, options } = pass;
  const { env, limits, rule, signal } = options;
  let plugin: PluginPackage | undefined;
  let connection: PluginConnection | undefined;
  let views: Declarations["views"] = [];
  const end = () => void connection?.close();
  signal.addEventListener("abort", end);
  try {
    // Disabled meanwhile: the delivery in flight was its last.
    while (!signal.aborted && pass.enabled()) {
      const next = due(pass);
      if (next === undefined) break;
      const { cursor, batch, skipped } = next;
      if (batch.length === 0) {
        store.skip(id, cursor, skipped);
        // Nothing else here waits for anything, and the runner's other work must get its turn.
        await setImmediate();
        continue;
      }
      // Read, and its files checked against their digest, only when there is an event for it.
      plugin ??= pass.package();
      if (connection === undefined) {
        const session = await openPlugin(
          plugin,
          factory,
          { env, limits, endWithHost: false },
          (opened) => {
            connection = opened;
          },
        );
        ({ connection } = session);
        ({ views } = session.registered);
        // What it declares now is what a page says it adds, also where `doctor` never ran.
        keepDeclared(id, factory.id, session.registered, env);
      }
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
        views,
        events: batch,
      });
      store.commit(id, { cursor, events: batch.length, ms, skipped }, records);
    }
    if (!signal.aborted) await connection?.shutdown();
  } finally {
    signal.removeEventListener("abort", end);
    await connection?.close();
  }
}

/** One plugin's pass, with what goes wrong counted against the plugin and never thrown. */
async function passFor(
  record: PluginRecord,
  binding: PluginBinding,
  factory: RegisteredFactory,
  options: DeliverOptions,
): Promise<number | undefined> {
  const { id } = record.manifest;
  const store = ExtensionStore.open(factory.id, options.env);
  try {
    const before = store.delivery(id);
    if (before.pausedAt !== undefined) return undefined;
    if ((before.retryAt ?? 0) > Date.now()) return before.retryAt;
    try {
      await deliverTo({
        id,
        // What was granted says which types to look for.
        types: binding.events.map((key) => key.replace(/@\d+$/, "")),
        factory,
        store,
        options,
        enabled: () =>
          bindingsOf(id, options.env).some((b) => b.factory.id === factory.id),
        package: () => startable(record, binding, options.env),
      });
      return undefined;
    } catch (error) {
      // The runner ended it: nothing the plugin did.
      if (options.signal.aborted) return undefined;
      const after = store.failed(id, plain(messageOf(error)), options.rule);
      if (after.pausedAt === undefined) return after.retryAt;
      options.log(
        `plugin ${id} is paused for ${factory.name} after ${after.failures} failed deliveries: ${after.lastError ?? ""}; see: ofs plugin doctor ${id}; resume with: ofs plugin enable ${id} --factory ${factory.id}`,
      );
      return undefined;
    }
  } finally {
    store.close();
  }
}

/**
 * Delivers what is due to every plugin enabled for the factory with a subscription, each plugin
 * by itself, so that a slow one holds up no other. Returns when the earliest plugin that failed
 * is to be tried again, in milliseconds, or undefined when none waits.
 */
export async function deliverPending(
  factory: RegisteredFactory,
  options: DeliverOptions,
): Promise<number | undefined> {
  const passes: Promise<number | undefined>[] = [];
  for (const record of listPlugins(options.env)) {
    const binding = bindingsOf(record.manifest.id, options.env).find(
      (bound) => bound.factory.id === factory.id,
    );
    if (binding !== undefined && binding.events.length > 0)
      passes.push(passFor(record, binding, factory, options));
  }
  const waits = (await Promise.all(passes)).filter((at) => at !== undefined);
  return waits.length === 0 ? undefined : Math.min(...waits);
}
