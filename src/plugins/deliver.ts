/**
 * Delivering a factory's published events to the plugins that subscribed to them
 * (docs/plugins.md, "Deliveries"). It follows the log and is called by the runner between its
 * looks, never by a task: an event is read after it was committed, and a task waits for nothing
 * here.
 *
 * For each plugin the host keeps a cursor in the extension store. A pass reads what lies after it,
 * starts the plugin, hands it the events in the order of the log, some at a time, and moves the
 * cursor when the plugin has answered and its records are stored, in one step. So an event is
 * delivered at least once, and again after anything that went wrong before that step.
 */
import { z } from "zod";
import { readPublished } from "../published/read.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { PluginConnection, PluginLimits } from "./connection.js";
import { notStarted } from "./doctor.js";
import { messageOf, plain, PluginError } from "./errors.js";
import { ExtensionStore, type RetryRule } from "./extension-store.js";
import type { PluginPackage } from "./manifest.js";
import { checkAnswer } from "./records.js";
import { openPlugin } from "./run.js";
import {
  bindingsOf,
  listPlugins,
  packageState,
  type PluginBinding,
  type PluginRecord,
} from "./store.js";

/** How deliveries are bounded and followed up. */
export interface DeliveryRule extends RetryRule {
  /** The most events of one `events.deliver`. */
  readonly batch: number;
  /** How long the plugin may take to answer one. */
  readonly answerMs: number;
}

export const DELIVERY_RULE: DeliveryRule = {
  batch: 50,
  answerMs: 10_000,
  backoffMs: 1000,
  failures: 5,
};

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
}

/** The published events after the plugin's cursor, at most `limit`. */
function due(
  { id, types, factory, store, options }: Omit<Pass, "enabled">,
  limit: number,
) {
  const read = { limit, types, env: options.env };
  const { cursor } = store.delivery(id);
  return readPublished(
    factory,
    cursor === undefined ? read : { ...read, after: cursor },
  );
}

/** Hands the plugin what lies after its cursor, a batch at a time, until nothing is left. */
async function deliverTo(pass: Pass, plugin: PluginPackage): Promise<void> {
  const { id, factory, store, options } = pass;
  const { env, limits, rule, signal } = options;
  let connection: PluginConnection | undefined;
  const end = () => void connection?.close();
  signal.addEventListener("abort", end);
  try {
    // Disabled meanwhile: the delivery in flight was its last.
    while (!signal.aborted && pass.enabled()) {
      const entries = due(pass, rule.batch);
      const last = entries.at(-1);
      if (last === undefined) break;
      connection ??= (
        await openPlugin(
          plugin,
          factory,
          { env, limits, endWithHost: false },
          (opened) => {
            connection = opened;
          },
        )
      ).connection;
      const batch = entries.map((entry) => entry.event);
      const from = performance.now();
      const answer = await connection.request(
        "events.deliver",
        // As JSON: an optional field that is not set is left out.
        { events: z.array(z.json()).parse(batch) },
        z.json(),
        rule.answerMs,
      );
      const ms = Math.round(performance.now() - from);
      const records = checkAnswer(answer, plugin.manifest, batch);
      store.commit(
        id,
        { cursor: last.cursor, events: batch.length, ms },
        records,
      );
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
      // What was granted says which types to look for; the package is read, and its files
      // checked against their digest, only when something is due.
      const types = binding.events.map((key) => key.replace(/@\d+$/, ""));
      const enabled = () =>
        bindingsOf(id, options.env).some((b) => b.factory.id === factory.id);
      const pass: Pass = { id, types, factory, store, options, enabled };
      if (due(pass, 1).length > 0)
        await deliverTo(pass, startable(record, binding, options.env));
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
