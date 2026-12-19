/**
 * Runtime assembly: the machine config, the registry, and per registered factory its state
 * store, agent driver, workspaces and executor. One `Runtime` serves every factory on the
 * machine; each factory keeps its own store, sessions and workspaces.
 */
import { z } from "zod";
import type { CommandEnvRule } from "../exec/command-env.js";
import { factoryDefaults } from "../exec/config.js";
import {
  Executor,
  type ExecutorOptions,
  type StepInfo,
} from "../exec/executor.js";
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
import {
  applyPolicyOverride,
  defaultPermissionPolicy,
  type PermissionPolicy,
} from "../harness/permissions.js";
import { validateFactory } from "../load/index.js";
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
import { MachineState, type MachineTiming } from "./machine.js";
import { ReviewPolicy } from "../review/policy.js";
import { applyRoles } from "../review/roles.js";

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

/** The `permissions` of a factory's `x-ofs` block (checked by `applyPolicyOverride`). */
const xofsPermissionsSchema = z.object({ permissions: z.unknown() });

/** Options of a `FactoryRuntime`, passed on to its executor. */
interface FactoryRuntimeOptions {
  leaseTtlMs?: number;
  env?: NodeJS.ProcessEnv;
  review?: ReviewPolicy;
  /** The machine's rule for the environment of check and `openIf` commands (docs/config.md). */
  commands?: CommandEnvRule;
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
    const executorOptions: ExecutorOptions = {
      factory: effective,
      store,
      driver,
      workspaces,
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
    this.executor = new Executor(executorOptions);
  }

  /** Called after every committed step of any task of this factory. Returns the unsubscribe function. */
  onStep(listener: (info: StepInfo) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

export class Runtime {
  readonly env: NodeJS.ProcessEnv;
  readonly cwd: string;
  readonly pollMs: number;
  readonly machine: MachineState;
  private readonly options: RuntimeOptions;
  private readonly stores = new Map<string, Store>();
  private readonly prepared = new Map<string, Promise<FactoryRuntime>>();

  constructor(options: RuntimeOptions = {}) {
    this.options = options;
    this.env = options.env ?? process.env;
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
    let pending = this.prepared.get(entry.id);
    if (!pending) {
      pending = this.build(entry);
      this.prepared.set(entry.id, pending);
      pending.catch(() => this.prepared.delete(entry.id));
    }
    return pending;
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
    for (const pending of all) {
      const ready = await pending.catch(() => undefined);
      await ready?.driver.close().catch(() => undefined);
    }
    for (const store of this.stores.values()) store.close();
    this.stores.clear();
    this.machine.close();
  }

  private async build(entry: RegisteredFactory): Promise<FactoryRuntime> {
    const config = this.config();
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
      }),
      // A command stage whose shell this machine lacks fails every visit, and there is nobody to
      // ask again: the factory is refused before a task starts (docs/execution.md).
      ...checkRunShells(effective, this.env),
    );
    const machinePolicy = applyPolicyOverride(
      defaultPermissionPolicy(this.env),
      config.permissions,
      "config.yaml permissions",
    );
    const xofs = xofsPermissionsSchema.safeParse(effective.ext["x-ofs"]);
    const factoryOverride = xofs.success ? xofs.data.permissions : undefined;
    const factoryPolicy = applyPolicyOverride(
      machinePolicy.policy,
      factoryOverride,
      "x-ofs.permissions",
    );
    problems.push(...machinePolicy.diagnostics, ...factoryPolicy.diagnostics);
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
      review: new ReviewPolicy({ roles: config.roles ?? {} }),
      // The commands the runtime runs for this factory see the fixed list and the names this
      // machine passes through, and nothing else of the runtime's environment (docs/config.md).
      commands: { parent: this.env, pass: config.commands.env.pass },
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
