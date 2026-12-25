/**
 * A build of a registered factory: its validated definition, state store, agent driver and
 * executor (`Runtime` in `runtime.ts` makes and keeps them, and loads this module when it builds
 * one). One build is of one source of the factory's files: its working tree, or one commit of a
 * branch (414).
 */
import type { CommandEnvRule } from "../exec/command-env.js";
import type { Executor, ExecutorOptions, StepInfo } from "../exec/executor.js";
import type { FactorySourceRecord } from "../exec/factory-source-types.js";
import type { Store } from "../exec/store.js";
import type { WorkGate } from "../exec/work.js";
import type { MachineRoles } from "../exec/task-roles.js";
import type { Identities } from "../identity/tokens.js";
import type {
  AgentDriver,
  Diagnostic,
  EffectiveFactory,
  SessionTable,
} from "../model/types.js";
import type { AdapterLaunch } from "../harness/launch.js";
import type { MachineConfig, RegisteredFactory } from "../registry/config.js";
import type { SourceRead } from "../registry/factory-source.js";
import type { GitWorktreeWorkspaces } from "../registry/worktrees.js";
import type { ReviewPolicy } from "../review/policy.js";

/** Options of a `FactoryRuntime`, passed on to its executor. */
export interface FactoryRuntimeOptions {
  leaseTtlMs: number | undefined;
  cancelPollMs: number;
  env?: NodeJS.ProcessEnv;
  review?: ReviewPolicy;
  /** The workers and the review policy under the machine's roles as they are now. */
  roles?: () => MachineRoles;
  /** The machine's rule for the environment of check and `openIf` commands (docs/config.md). */
  commands: CommandEnvRule;
  /** The machine's work pool, where checks and command stages wait for their units. */
  work?: WorkGate;
  /** This machine's named GitHub identities, for a delivering stage's `x-ofs.deliver.as`. */
  identities?: Identities;
  /** The machine's `defaultHarness`, which the judge of a gate's policy runs on (docs/autonomy.md). */
  defaultHarnessType: string;
  /** What the task of an approved proposal may not change (docs/improve.md). */
  changeLimits: NonNullable<ExecutorOptions["changeLimits"]>;
  /** Digest of the factory as its files resolve, before this machine's roles (decision 256). */
  digest: string;
  /** The digest of the factory's files as they are now, read again (decision 260). */
  fresh: () => Promise<string>;
  /** The executor's class; `assemble` loads `exec/executor.ts` when it prepares a factory (373). */
  executorClass: new (
    options: ExecutorOptions,
  ) => Executor;
}

/** A build of a factory used by one run. Call `done` when the run ends. */
export interface BuildUse {
  build: FactoryRuntime;
  done: () => Promise<void>;
  /**
   * Where the build's files were read from, as a task created on it records it (414): for a
   * new task the setting as it is now, for an existing task what its log records.
   */
  source: FactorySourceRecord;
  /**
   * The folder the build's files were read from: the registered folder for the working tree,
   * the copy of the commit for a branch. A poll trigger's command runs here (docs/execution.md).
   */
  root: string;
}

/** A factory's files, read and validated, with the machine config they were read with. */
export interface LoadedFactory {
  config: MachineConfig;
  validated: EffectiveFactory;
  diagnostics: Diagnostic[];
  /** Where the files were read from (414). */
  read: SourceRead;
}

/** What a build is made of: the factory, its validated definition, its store, driver and workspaces. */
export interface FactoryRuntimeParts {
  entry: RegisteredFactory;
  effective: EffectiveFactory;
  store: Store;
  driver: AgentDriver;
  /** Warnings from validation and the capability check. */
  warnings: Diagnostic[];
  workspaces: GitWorktreeWorkspaces;
}

/** How the agents of a driver are kept from folders of the machine. */
export interface DriverApart {
  /** Folders whose files they are refused, whatever the policy allows. */
  keepOut: readonly string[];
  /** Folders inside those that they are not refused. */
  except?: readonly string[];
  /** How their processes are started. */
  launch?: AdapterLaunch;
}

/** A registered factory, validated and ready to run tasks. */
export class FactoryRuntime {
  private readonly listeners = new Set<(info: StepInfo) => void>();
  readonly executor: Executor;
  /**
   * Builds another agent driver with this factory's adapters and permission policy, on the given
   * session table (scorers and benchmarks use their own, so they never touch the factory's
   * sessions). The caller closes it. Set by the runtime. `apart`: what the agents of a
   * benchmark trial are kept from.
   */
  createDriver?: (sessions: SessionTable, apart?: DriverApart) => AgentDriver;
  readonly entry: RegisteredFactory;
  readonly effective: EffectiveFactory;
  readonly store: Store;
  readonly driver: AgentDriver;
  /** Warnings from validation and the capability check. */
  readonly warnings: Diagnostic[];
  /** The workers under the machine's roles as they are now, for a turn beside a task's own. */
  readonly roles: (() => MachineRoles) | undefined;
  /** The digest new tasks record and running tasks are checked against (decision 256). */
  readonly digest: string;

  constructor(parts: FactoryRuntimeParts, options: FactoryRuntimeOptions) {
    const { entry, effective, store, driver, warnings, workspaces } = parts;
    this.entry = entry;
    this.effective = effective;
    this.store = store;
    this.driver = driver;
    this.warnings = warnings;
    this.roles = options.roles;
    this.digest = options.digest;
    const executorOptions: ExecutorOptions = {
      factory: effective,
      store,
      driver,
      workspaces,
      factoryDigest: options.digest,
      freshDigest: options.fresh,
      leaseTtlMs: options.leaseTtlMs,
      cancelPollMs: options.cancelPollMs,
      commands: options.commands,
      defaultHarnessType: options.defaultHarnessType,
      changeLimits: options.changeLimits,
      onStep: (info) => {
        for (const listener of this.listeners) listener(info);
      },
    };
    if (options.work !== undefined) executorOptions.work = options.work;
    if (options.env !== undefined) executorOptions.env = options.env;
    if (options.review !== undefined) executorOptions.review = options.review;
    if (options.roles !== undefined) executorOptions.roles = options.roles;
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
