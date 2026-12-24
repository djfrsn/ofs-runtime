/**
 * One pass of the runner for one plugin and one factory: what the deliveries (`deliver.ts`) and
 * the jobs (`jobs.ts`) of it share, the plugin's process above all. They take turns in it, so a
 * job never overlaps a delivery or another job of the same plugin and factory.
 */
import type { RegisteredFactory } from "../registry/config.js";
import type { PluginConnection, PluginLimits } from "./connection.js";
import { readCredentials } from "./credentials.js";
import { PluginError } from "./errors.js";
import type { DeliveryRule, ExtensionStore } from "./extension-store.js";
import type { PluginPackage } from "./manifest.js";
import type { Declarations } from "./protocol.js";
import { openPlugin } from "./run.js";
import type { Values } from "./settings-store.js";
import { keepDeclared, type PluginBinding } from "./store.js";

export interface DeliverOptions {
  readonly env: NodeJS.ProcessEnv;
  readonly limits: PluginLimits;
  readonly rule: DeliveryRule;
  /** Aborted when the runner ends: plugins are ended, and what they had not answered stays due. */
  readonly signal: AbortSignal;
  /** One line when a plugin is paused. */
  readonly log: (line: string) => void;
  /** The clock that waits and jobs go by, in milliseconds. Default `Date.now`. */
  readonly now?: (() => number) | undefined;
}

/** A plugin that may be started, with what a person supplied for it. */
export interface Startable {
  readonly plugin: PluginPackage;
  readonly values: Values;
}

/** What one pass for one plugin needs. */
export interface Pass {
  readonly id: string;
  readonly binding: PluginBinding;
  readonly factory: RegisteredFactory;
  readonly store: ExtensionStore;
  readonly options: DeliverOptions;
  readonly now: () => number;
  /** Whether a person's binding for the factory is still there. */
  enabled(): boolean;
  /** The package and its settings, read and checked; throws when the plugin may not be started. */
  startable(): Startable;
}

/** The plugin while it runs in a pass. */
export interface Started {
  readonly plugin: PluginPackage;
  readonly connection: PluginConnection;
  readonly registered: Declarations;
}

/** The plugin's process in one pass: started when there is something for it, and once. */
export class PassProcess {
  private readonly pass: Pass;
  private connection: PluginConnection | undefined;
  private started: Started | undefined;

  constructor(pass: Pass) {
    this.pass = pass;
  }

  /** Whether the plugin was started, and registered. */
  get used(): boolean {
    return this.started !== undefined;
  }

  async open(): Promise<Started> {
    if (this.started !== undefined) return this.started;
    const { id, factory, store, options } = this.pass;
    const { env, limits, signal } = options;
    // Read, and its files checked against their digest, only when there is something for it.
    const { plugin, values } = this.pass.startable();
    const { settings, sources } = values;
    const credentials = await readCredentials(sources, {
      env,
      ms: limits.sourceMs,
      signal,
    });
    // The runner ended while a source was asked: nothing would end the plugin again.
    if (signal.aborted) throw new PluginError("was ended by the host");
    const { connection, registered } = await openPlugin(
      plugin,
      factory,
      {
        env,
        limits,
        endWithHost: false,
        settings,
        credentials,
        records: (query) => store.own.page(id, query),
      },
      (opened) => {
        this.connection = opened;
      },
    );
    // What it declares now is what a page says it adds, and which jobs the runner looks for.
    keepDeclared(id, factory.id, registered, env);
    store.jobs.declared(
      id,
      registered.jobs.map((job) => job.id),
    );
    this.started = { plugin, connection, registered };
    return this.started;
  }

  /** Asks the plugin to end; throws when it does not end as it should. */
  async shutdown(): Promise<void> {
    await this.connection?.shutdown();
  }

  /** Leaves no process behind. */
  async close(): Promise<void> {
    await this.connection?.close();
  }
}
