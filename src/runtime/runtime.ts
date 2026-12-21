/**
 * Runtime assembly: the machine config, the registry, and per registered factory its state
 * store, agent driver, workspaces and executor. One `Runtime` serves every factory on the
 * machine; each factory keeps its own store, sessions and workspaces.
 */
import { factoryDefaults } from "../exec/config.js";
import { factoryDigest, factorySource } from "../exec/factory-digest.js";
import { ofsHome } from "../exec/home.js";
import { checkRunShells } from "../exec/shells.js";
import { Store, type StoreOptions } from "../exec/store.js";
import { resolveAdapters, type AdapterConfig } from "../harness/adapters.js";
import { checkCapabilities } from "../harness/capabilities.js";
import {
  AcpAgentDriver,
  type AcpAgentDriverOptions,
} from "../harness/driver.js";
import type { HarnessEventListener } from "../harness/events.js";
import { factoryPermissionPolicy } from "../harness/factory-policy.js";
import type { PermissionPolicy } from "../harness/permissions.js";
import {
  turnLimits,
  type AgentDriver,
  type Diagnostic,
  type EffectiveFactory,
  type SessionTable,
} from "../model/types.js";
import {
  componentSourceOptions,
  readConfig,
  type MachineConfig,
  type RegisteredFactory,
} from "../registry/config.js";
import type { SourceRead } from "../registry/factory-source.js";
import { findCheckout, findFactory } from "../registry/registry.js";
import { GitWorktreeWorkspaces } from "../registry/worktrees.js";
import type { ForgeFetch } from "../identity/forge.js";
import { machineIdentities } from "../identity/machine.js";
import { MachineState, type MachineTiming } from "./machine.js";
import { reviewPolicyFor } from "../review/policy.js";
import { applyRoles, workerRoleAdapters } from "../review/roles.js";
// Types only: the class is loaded when a factory is built, as the executor is (373).
import type {
  BuildUse,
  FactoryRuntime,
  FactoryRuntimeOptions,
  LoadedFactory,
} from "./factory-runtime.js";

export type { BuildUse, FactoryRuntime } from "./factory-runtime.js";

/** The factory cannot run: invalid files, unsupported capabilities, a bad policy or config. */
export class FactoryNotRunnableError extends Error {
  readonly factory: RegisteredFactory;
  /** What was found: the errors that stop the factory, and the warnings found along the way. */
  readonly diagnostics: Diagnostic[];

  constructor(
    factory: RegisteredFactory,
    diagnostics: Diagnostic[],
    message?: string,
  ) {
    super(message ?? `factory ${factory.name} (${factory.id}) cannot run`);
    this.factory = factory;
    this.diagnostics = diagnostics;
  }
}

/** What a driver factory gets to build the agent driver of one factory. */
interface DriverContext {
  factory: EffectiveFactory;
  entry: RegisteredFactory;
  /** The factory's session table (in its state store). */
  sessions: SessionTable;
  adapters: Record<string, AdapterConfig>;
  policy: PermissionPolicy;
  /** The runtime's environment (the parent environment of agent processes). */
  env: NodeJS.ProcessEnv;
  onEvent?: HarnessEventListener;
}

export type DriverFactory = (context: DriverContext) => AgentDriver;

export interface RuntimeOptions {
  /** Environment: `OFS_HOME`, and the parent environment of agent processes. Default `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Builds each factory's agent driver. Default: an `AcpAgentDriver`. Tests inject the fake agent. */
  driverFactory?: DriverFactory;
  /** Current directory for factory selection. Default `process.cwd()`. */
  cwd?: string;
  /** Slot and runtime-process heartbeat timing. */
  timing?: MachineTiming;
  /** How often a waiting command checks for a free slot or follows another runner. Default 500 ms. */
  pollMs?: number;
  /** Task lease TTL for the executors. Default the executor's (60 s). */
  leaseTtlMs?: number;
  /** Transcript events of the default driver (tool calls, permissions). */
  onHarnessEvent?: HarnessEventListener;
  /** Clock of the state stores (event times), in ms. Default `Date.now`. Fixtures pass a fixed clock. */
  now?: () => number;
  /** The one request an App identity makes (docs/delivery.md). Default: the global fetch. */
  forge?: ForgeFetch;
}

export class Runtime {
  readonly env: NodeJS.ProcessEnv;
  /** The one request an App identity makes; `ofs doctor` makes it too (docs/delivery.md). */
  readonly forge: ForgeFetch | undefined;
  readonly cwd: string;
  readonly pollMs: number;
  readonly machine: MachineState;
  private readonly options: RuntimeOptions;
  private readonly stores = new Map<string, Store>();
  /** The newest build of each factory and source of its files, by `buildKey` (D-ref-1). */
  private readonly prepared = new Map<string, Promise<FactoryRuntime>>();
  /** Builds a newer one replaced that runs still use, by `buildKey` (decision 260). */
  private readonly retired = new Map<string, Set<FactoryRuntime>>();
  /** How many runs use each build (`use`). */
  private readonly users = new Map<FactoryRuntime, number>();
  /** The last `use` of each build key: one at a time reads the files and rebuilds. */
  private readonly using = new Map<string, Promise<FactoryRuntime>>();

  constructor(options: RuntimeOptions = {}) {
    this.options = options;
    this.env = options.env ?? process.env;
    this.forge = options.forge;
    this.cwd = options.cwd ?? process.cwd();
    this.pollMs = options.pollMs ?? 500;
    this.machine = MachineState.open(this.env, options.timing);
  }

  get home(): string {
    return ofsHome(this.env);
  }

  /** The machine config, read fresh. */
  config(): MachineConfig {
    return readConfig(this.env);
  }

  factories(): RegisteredFactory[] {
    return this.config().factories;
  }

  factory(selector: string): RegisteredFactory {
    return findFactory(this.factories(), selector);
  }

  /**
   * A registered factory's state store, by its registered name and path. Needs no valid factory.
   */
  store(entry: RegisteredFactory): Store {
    let store = this.stores.get(entry.id);
    if (!store) {
      const storeOptions: StoreOptions = { env: this.env };
      if (this.options.now) storeOptions.now = this.options.now;
      store = Store.open({ name: entry.name, root: entry.path }, storeOptions);
      if (store.factoryId !== entry.id) {
        store.close();
        throw new FactoryNotRunnableError(
          entry,
          [],
          `the registry entry of ${entry.name} does not match its state (${entry.id}); run: ofs register ${entry.path}`,
        );
      }
      this.stores.set(entry.id, store);
    }
    return store;
  }

  /**
   * Where the factory's files are read from (D-ref-1): for an existing task (`taskId`) the source
   * its log records, for a new task the setting as it is now (a remote-tracking branch is fetched;
   * `withState` adds the working tree's git state to the record). A source that cannot be read
   * refuses the factory.
   */
  async source(
    entry: RegisteredFactory,
    taskId?: string,
    withState = true,
  ): Promise<SourceRead> {
    // Loaded here: reading the state of a task needs no git source (373).
    const sources = await import("../registry/factory-source.js");
    try {
      return taskId === undefined
        ? await sources.readSource(entry, this.env, { withState })
        : await sources.readTaskSource(
            entry,
            factorySource(this.store(entry), taskId),
            this.env,
          );
    } catch (error) {
      if (error instanceof sources.FactorySourceError)
        throw new FactoryNotRunnableError(entry, [], error.message);
      throw error;
    }
  }

  /**
   * Validates the factory, checks capabilities and builds its driver and executor (cached per
   * source), from `read` or else from the source a new task would read.
   */
  async prepare(
    entry: RegisteredFactory,
    read?: SourceRead,
  ): Promise<FactoryRuntime> {
    const from = read ?? (await this.source(entry, undefined, false));
    const key = buildKey(entry, from);
    return this.prepared.get(key) ?? this.newest(key, this.build(entry, from));
  }

  /**
   * The digest of the factory's files as they are now, validation only and no driver: from the
   * source of the task `taskId`, or the source a new task would read.
   */
  async freshDigest(
    entry: RegisteredFactory,
    taskId?: string,
  ): Promise<string> {
    const read = await this.source(entry, taskId, false);
    return factoryDigest((await this.load(entry, read)).validated);
  }

  /**
   * A build of the factory's files as they are now, for one run (decision 260): the
   * newest build when its digest is the files', else a new build, which becomes the newest. A
   * replaced build stays open while runs use it and is closed when the last one ends. With
   * `taskId` the files are read from that task's recorded source, else from the setting a new
   * task would use (D-ref-1).
   */
  async use(entry: RegisteredFactory, taskId?: string): Promise<BuildUse> {
    const read = await this.source(entry, taskId);
    const key = buildKey(entry, read);
    const previous = this.using.get(key);
    const next = (previous ?? Promise.resolve(undefined))
      .catch(() => undefined)
      .then(async () => {
        const build = await this.current(entry, key, read);
        this.users.set(build, (this.users.get(build) ?? 0) + 1);
        return build;
      });
    this.using.set(key, next);
    let build: FactoryRuntime;
    try {
      build = await next;
    } finally {
      // Settled, the chain holds nothing a later `use` must wait for: no build is kept by it.
      if (this.using.get(key) === next) this.using.delete(key);
    }
    let ended = false;
    return {
      build,
      source: read.record,
      done: async () => {
        if (ended) return;
        ended = true;
        await this.unuse(key, build);
      },
    };
  }

  /** Closes the drivers of a prepared factory (stopping its agent processes); the next `prepare` builds new ones. */
  async release(entry: RegisteredFactory): Promise<void> {
    // Deleting the entry a `Map` iteration is on is allowed; the rest are still visited.
    for (const [key, pending] of this.prepared) {
      if (!key.startsWith(`${entry.id}\n`)) continue;
      this.prepared.delete(key);
      const ready = await pending.catch(() => undefined);
      await ready?.driver.close();
    }
  }

  async close(): Promise<void> {
    const all = [...this.prepared.values()];
    this.prepared.clear();
    const retired = [...this.retired.values()].flatMap((set) => [...set]);
    this.retired.clear();
    for (const pending of all) {
      const ready = await pending.catch(() => undefined);
      await ready?.driver.close().catch(() => undefined);
    }
    for (const build of retired)
      await build.driver.close().catch(() => undefined);
    for (const store of this.stores.values()) store.close();
    this.stores.clear();
    this.machine.close();
  }

  /** Makes `pending` the newest build of its key; a failed build is forgotten. */
  private newest(
    key: string,
    pending: Promise<FactoryRuntime>,
  ): Promise<FactoryRuntime> {
    this.prepared.set(key, pending);
    pending.catch(() => {
      if (this.prepared.get(key) === pending) this.prepared.delete(key);
    });
    return pending;
  }

  /** The newest build when the files are still the ones it was built from, else a new build. */
  private async current(
    entry: RegisteredFactory,
    key: string,
    read: SourceRead,
  ): Promise<FactoryRuntime> {
    const newest = await this.prepared.get(key)?.catch(() => undefined);
    if (newest === undefined) return this.prepare(entry, read);
    const loaded = await this.load(entry, read);
    if (factoryDigest(loaded.validated) === newest.digest) return newest;
    // The files changed since the newest build: it is kept only for the runs that use it.
    if ((this.users.get(newest) ?? 0) === 0)
      await newest.driver.close().catch(() => undefined);
    else {
      const set = this.retired.get(key) ?? new Set<FactoryRuntime>();
      set.add(newest);
      this.retired.set(key, set);
    }
    return this.newest(key, this.assemble(entry, loaded));
  }

  /** A run ended on `build`: a replaced build no run uses any more is closed. */
  private async unuse(key: string, build: FactoryRuntime): Promise<void> {
    const left = (this.users.get(build) ?? 1) - 1;
    if (left > 0) {
      this.users.set(build, left);
      return;
    }
    this.users.delete(build);
    if (this.retired.get(key)?.delete(build))
      await build.driver.close().catch(() => undefined);
  }

  private async build(
    entry: RegisteredFactory,
    read: SourceRead,
  ): Promise<FactoryRuntime> {
    return this.assemble(entry, await this.load(entry, read));
  }

  /** Reads and validates the factory's files from `read` (the validator loads here, 373); refuses invalid files and a changed name. */
  private async load(
    entry: RegisteredFactory,
    read: SourceRead,
  ): Promise<LoadedFactory> {
    const config = this.config();
    const { validateFactory } = await import("../load/index.js");
    const { effective: validated, diagnostics } = await validateFactory(
      read.root,
      {
        defaultHarnessType: config.defaultHarness,
        ...componentSourceOptions(config, this.env),
      },
    );
    if (!validated)
      throw new FactoryNotRunnableError(
        entry,
        diagnostics,
        `factory ${entry.name} (${entry.id}) is not valid`,
      );
    if (validated.name !== entry.name) {
      throw new FactoryNotRunnableError(
        entry,
        [],
        `factory.yaml now names the factory ${validated.name}, but it is registered as ${entry.name}; run: ofs register ${entry.path}`,
      );
    }
    return { config, validated, diagnostics, read };
  }

  /** Builds the driver and executor of a validated factory, after the machine's checks. */
  private async assemble(
    entry: RegisteredFactory,
    { config, validated, diagnostics, read }: LoadedFactory,
  ): Promise<FactoryRuntime> {
    const problems: Diagnostic[] = [];
    const { adapters, diagnostics: adapterDiagnostics } = resolveAdapters(
      config.adapters,
    );
    problems.push(...adapterDiagnostics);
    // Workers with a role (`x-role`) get the adapter and model this machine maps the role to.
    const roles = applyRoles(validated, config.roles ?? {}, adapters);
    const effective = roles.effective;
    problems.push(
      ...roles.diagnostics,
      ...checkCapabilities(effective, adapters, {
        acknowledgeLocalRunner: config.acknowledgeLocalRunners,
        // A review picks one of the role's candidates per task: warn about all of their adapters.
        alsoRunsOn: workerRoleAdapters(effective, config.roles ?? {}),
      }),
      // A command stage whose shell this machine lacks fails every visit, and there is nobody to
      // ask again: the factory is refused before a task starts (docs/execution.md).
      ...checkRunShells(effective, this.env),
    );
    const factoryPolicy = factoryPermissionPolicy({
      factory: effective,
      machine: config.permissions,
      env: this.env,
    });
    problems.push(...factoryPolicy.diagnostics);
    const errors = problems.filter((d) => d.severity === "error");
    const warnings = [...diagnostics, ...problems].filter(
      (d) => d.severity === "warning",
    );
    if (errors.length > 0) {
      // The warnings go with the errors: a factory that cannot run here may also be leaving
      // workers on its own adapter and model (`roles/partial`), and that has to be said too.
      throw new FactoryNotRunnableError(
        entry,
        [...errors, ...warnings],
        `factory ${entry.name} (${entry.id}) cannot run on this machine`,
      );
    }

    const store = this.store(entry);
    const context: DriverContext = {
      factory: effective,
      entry,
      sessions: store.sessions,
      adapters,
      policy: factoryPolicy.policy,
      env: this.env,
    };
    if (this.options.onHarnessEvent)
      context.onEvent = this.options.onHarnessEvent;
    const createDriver = (sessions: SessionTable): AgentDriver => {
      if (this.options.driverFactory)
        return this.options.driverFactory({ ...context, sessions });
      const driverOptions: AcpAgentDriverOptions = {
        adapters,
        sessions,
        policy: context.policy,
        env: this.env,
        // Turns that belong to no stage (a judge, an improvement proposal) carry no limits
        // of their own: the factory's defaults are the driver's (docs/harness.md).
        turnLimits: turnLimits(factoryDefaults(effective).turn),
        prices: config.prices,
      };
      if (context.onEvent) driverOptions.onEvent = context.onEvent;
      return new AcpAgentDriver(driverOptions);
    };
    const driver = createDriver(store.sessions);
    const workspaces = new GitWorktreeWorkspaces({
      checkoutFor: (repo) => findCheckout(this.config(), repo),
    });
    const runtimeOptions: FactoryRuntimeOptions = {
      executorClass: (await import("../exec/executor.js")).Executor,
      // The factory's own files, before this machine's roles: the machine config is not in it.
      digest: factoryDigest(validated),
      // Read again from the same source: the working tree, or the same commit (D-ref-1).
      fresh: async () =>
        factoryDigest((await this.load(entry, read)).validated),
      review: reviewPolicyFor(config.roles ?? {}, validated, adapters),
      // The commands the runtime runs for this factory see the fixed list and the names this
      // machine passes through, and nothing else of the runtime's environment (docs/config.md).
      commands: { parent: this.env, pass: config.commands.env.pass },
      identities: machineIdentities(config, this.env, this.forge),
      leaseTtlMs: this.options.leaseTtlMs,
      cancelPollMs: this.pollMs,
    };
    const built = await import("./factory-runtime.js");
    const prepared = new built.FactoryRuntime(
      { entry, effective, store, driver, warnings, workspaces },
      runtimeOptions,
    );
    prepared.createDriver = createDriver;
    return prepared;
  }
}

/** The key of a build: the factory and the source of its files, `worktree` or a commit (D-ref-1). */
function buildKey(entry: RegisteredFactory, read: SourceRead): string {
  return `${entry.id}\n${read.key}`;
}

/** Opens the runtime for this machine (`$OFS_HOME` from `env`). Close it when done. */
export function openRuntime(options: RuntimeOptions = {}): Runtime {
  return new Runtime(options);
}
