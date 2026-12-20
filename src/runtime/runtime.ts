/**
 * Runtime assembly: the machine config, the registry, and per registered factory its state
 * store, agent driver, workspaces and executor. One `Runtime` serves every factory on the
 * machine; each factory keeps its own store, sessions and workspaces.
 */
import type { CommandEnvRule } from "../exec/command-env.js";
import { factoryDefaults } from "../exec/config.js";
import type { Executor, ExecutorOptions, StepInfo } from "../exec/executor.js";
import { factoryDigest } from "../exec/factory-digest.js";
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
import { findCheckout, findFactory } from "../registry/registry.js";
import { GitWorktreeWorkspaces } from "../registry/worktrees.js";
import type { ForgeFetch } from "../identity/forge.js";
import { machineIdentities } from "../identity/machine.js";
import type { Identities } from "../identity/tokens.js";
import { MachineState, type MachineTiming } from "./machine.js";
import { ReviewPolicy } from "../review/policy.js";
import { applyRoles, workerRoleAdapters } from "../review/roles.js";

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

/** Options of a `FactoryRuntime`, passed on to its executor. */
interface FactoryRuntimeOptions {
  leaseTtlMs?: number;
  env?: NodeJS.ProcessEnv;
  review?: ReviewPolicy;
  /** The machine's rule for the environment of check and `openIf` commands (docs/config.md). */
  commands?: CommandEnvRule;
  /** This machine's named GitHub identities, for a delivering stage's `x-ofs.deliver.as`. */
  identities?: Identities;
  /** Digest of the factory as its files resolve, before this machine's roles (decision 256). */
  digest: string;
  /** The digest of the factory's files as they are now, read again (decision 260). */
  fresh: () => Promise<string>;
  /** The executor's class; `assemble` loads `exec/executor.ts` when it prepares a factory (D-start-3). */
  executorClass: new (
    options: ExecutorOptions,
  ) => Executor;
}

/** A build of a factory used by one run. Call `done` when the run ends. */
export interface BuildUse {
  build: FactoryRuntime;
  done: () => Promise<void>;
}

/** A factory's files, read and validated, with the machine config they were read with. */
interface LoadedFactory {
  config: MachineConfig;
  validated: EffectiveFactory;
  diagnostics: Diagnostic[];
}

/** A registered factory, validated and ready to run tasks. */
export class FactoryRuntime {
  private readonly listeners = new Set<(info: StepInfo) => void>();
  readonly executor: Executor;
  /**
   * Builds another agent driver with this factory's adapters and permission policy, on the given
   * session table (scorers and benchmarks use their own, so they never touch the factory's
   * sessions). The caller closes it. Set by the runtime.
   */
  createDriver?: (sessions: SessionTable) => AgentDriver;
  readonly entry: RegisteredFactory;
  readonly effective: EffectiveFactory;
  readonly store: Store;
  readonly driver: AgentDriver;
  /** Warnings from validation and the capability check. */
  readonly warnings: Diagnostic[];
  /** The digest new tasks record and running tasks are checked against (decision 256). */
  readonly digest: string;

  constructor(
    entry: RegisteredFactory,
    effective: EffectiveFactory,
    store: Store,
    driver: AgentDriver,
    warnings: Diagnostic[],
    workspaces: GitWorktreeWorkspaces,
    options: FactoryRuntimeOptions,
  ) {
    this.entry = entry;
    this.effective = effective;
    this.store = store;
    this.driver = driver;
    this.warnings = warnings;
    this.digest = options.digest;
    const executorOptions: ExecutorOptions = {
      factory: effective,
      store,
      driver,
      workspaces,
      factoryDigest: options.digest,
      freshDigest: options.fresh,
      onStep: (info) => {
        for (const listener of this.listeners) listener(info);
      },
    };
    if (options.leaseTtlMs !== undefined)
      executorOptions.leaseTtlMs = options.leaseTtlMs;
    if (options.env !== undefined) executorOptions.env = options.env;
    if (options.review !== undefined) executorOptions.review = options.review;
    if (options.commands !== undefined)
      executorOptions.commands = options.commands;
    if (options.identities !== undefined)
      executorOptions.identities = options.identities;
    this.executor = new options.executorClass(executorOptions);
  }

  /** Called after every committed step of any task of this factory. Returns the unsubscribe function. */
  onStep(listener: (info: StepInfo) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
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
  /** The newest build of each factory, by id. */
  private readonly prepared = new Map<string, Promise<FactoryRuntime>>();
  /** Builds a newer one replaced that runs still use, by factory id (decision 260). */
  private readonly retired = new Map<string, Set<FactoryRuntime>>();
  /** How many runs use each build (`use`). */
  private readonly users = new Map<FactoryRuntime, number>();
  /** The last `use` of each factory: one at a time reads the files and rebuilds. */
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
   * The state store of a registered factory, opened by its registered name and path (so a
   * renamed factory.yaml cannot move its state). Needs no valid factory.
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

  /** Validates the factory, checks capabilities and builds its driver and executor (cached). */
  prepare(entry: RegisteredFactory): Promise<FactoryRuntime> {
    return this.prepared.get(entry.id) ?? this.newest(entry, this.build(entry));
  }

  /** The digest of the factory's files as they are now: validation only, no driver. */
  async freshDigest(entry: RegisteredFactory): Promise<string> {
    return factoryDigest((await this.load(entry)).validated);
  }

  /**
   * A build of the factory's files as they are now, for one run (decision 260): the
   * newest build when its digest is the files', else a new build, which becomes the newest. A
   * replaced build stays open while runs use it and is closed when the last one ends.
   */
  async use(entry: RegisteredFactory): Promise<BuildUse> {
    const previous = this.using.get(entry.id);
    const next = (previous ?? Promise.resolve(undefined))
      .catch(() => undefined)
      .then(async () => {
        const build = await this.current(entry);
        this.users.set(build, (this.users.get(build) ?? 0) + 1);
        return build;
      });
    this.using.set(entry.id, next);
    const build = await next;
    let ended = false;
    return {
      build,
      done: async () => {
        if (ended) return;
        ended = true;
        await this.unuse(entry, build);
      },
    };
  }

  /** Closes the driver of a prepared factory (stopping its agent processes); the next `prepare` builds a new one. */
  async release(entry: RegisteredFactory): Promise<void> {
    const pending = this.prepared.get(entry.id);
    this.prepared.delete(entry.id);
    const ready = await pending?.catch(() => undefined);
    await ready?.driver.close();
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

  /** Makes `pending` the newest build of the factory; a failed build is forgotten. */
  private newest(
    entry: RegisteredFactory,
    pending: Promise<FactoryRuntime>,
  ): Promise<FactoryRuntime> {
    this.prepared.set(entry.id, pending);
    pending.catch(() => {
      if (this.prepared.get(entry.id) === pending)
        this.prepared.delete(entry.id);
    });
    return pending;
  }

  /** The newest build when the files are still the ones it was built from, else a new build. */
  private async current(entry: RegisteredFactory): Promise<FactoryRuntime> {
    const newest = await this.prepared.get(entry.id)?.catch(() => undefined);
    if (newest === undefined) return this.prepare(entry);
    const loaded = await this.load(entry);
    if (factoryDigest(loaded.validated) === newest.digest) return newest;
    // The files changed since the newest build: it is kept only for the runs that use it.
    if ((this.users.get(newest) ?? 0) === 0)
      await newest.driver.close().catch(() => undefined);
    else {
      const set = this.retired.get(entry.id) ?? new Set<FactoryRuntime>();
      set.add(newest);
      this.retired.set(entry.id, set);
    }
    return this.newest(entry, this.assemble(entry, loaded));
  }

  /** A run ended on `build`: a replaced build no run uses any more is closed. */
  private async unuse(
    entry: RegisteredFactory,
    build: FactoryRuntime,
  ): Promise<void> {
    const left = (this.users.get(build) ?? 1) - 1;
    if (left > 0) {
      this.users.set(build, left);
      return;
    }
    this.users.delete(build);
    if (this.retired.get(entry.id)?.delete(build))
      await build.driver.close().catch(() => undefined);
  }

  private async build(entry: RegisteredFactory): Promise<FactoryRuntime> {
    return this.assemble(entry, await this.load(entry));
  }

  /** Reads and validates the factory's files (the validator loads here, D-start-3); refuses invalid files and a changed name. */
  private async load(entry: RegisteredFactory): Promise<LoadedFactory> {
    const config = this.config();
    const { validateFactory } = await import("../load/index.js");
    const { effective: validated, diagnostics } = await validateFactory(
      entry.path,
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
    return { config, validated, diagnostics };
  }

  /** Builds the driver and executor of a validated factory, after the machine's checks. */
  private async assemble(
    entry: RegisteredFactory,
    { config, validated, diagnostics }: LoadedFactory,
  ): Promise<FactoryRuntime> {
    const problems: Diagnostic[] = [];
    const { adapters, diagnostics: adapterDiagnostics } = resolveAdapters(
      config.adapters,
    );
    problems.push(...adapterDiagnostics);
    // Workers with a role (`x-role`) get the adapter and model this machine maps the role to.
    const roles = applyRoles(validated, config.roles ?? {}, adapters);
    const effective = roles.effective;
    problems.push(...roles.diagnostics);
    problems.push(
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
      fresh: () => this.freshDigest(entry),
      review: new ReviewPolicy({ roles: config.roles ?? {} }),
      // The commands the runtime runs for this factory see the fixed list and the names this
      // machine passes through, and nothing else of the runtime's environment (docs/config.md).
      commands: { parent: this.env, pass: config.commands.env.pass },
      identities: machineIdentities(config, this.env, this.forge),
    };
    if (this.options.leaseTtlMs !== undefined)
      runtimeOptions.leaseTtlMs = this.options.leaseTtlMs;
    const prepared = new FactoryRuntime(
      entry,
      effective,
      store,
      driver,
      warnings,
      workspaces,
      runtimeOptions,
    );
    prepared.createDriver = createDriver;
    return prepared;
  }
}

/** Opens the runtime for this machine (`$OFS_HOME` from `env`). Close it when done. */
export function openRuntime(options: RuntimeOptions = {}): Runtime {
  return new Runtime(options);
}
