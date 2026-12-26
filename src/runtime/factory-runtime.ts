/**
 * A build of a registered factory: its validated definition, state store, agent driver and
 * executor (`Runtime` in `runtime.ts` makes and keeps them, and loads this module when it builds
 * one). One build is of one source of the factory's files (its working tree, or one commit of a
 * branch, 414), or of the copy a task runs under.
 */
import type { CommandEnvRule } from "../exec/command-env.js";
import type {
  BranchAsk,
  Executor,
  ExecutorOptions,
  StepInfo,
} from "../exec/executor.js";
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
  /** Chooses the branch of a task that asked for it, on the build the task runs on. */
  chooseBranch: (prepared: FactoryRuntime, ask: BranchAsk) => Promise<void>;
  /** Digest of the factory as its files resolve, before this machine's roles (decision 256). */
  digest: string;
  /** The executor's class; `assemble` loads `exec/executor.ts` when it prepares a factory (373). */
  executorClass: new (
    options: ExecutorOptions,
  ) => Executor;
}

/** A build used by one run of a task, made from the task's own copy of its factory. */
export interface TaskBuildUse {
  build: FactoryRuntime;
  /** To be called when the run ends. */
  done: () => Promise<void>;
}

/** A build of a factory's files as they are now. */
export interface BuildUse extends TaskBuildUse {
  /** Where the build's files were read from, as a task created on it records it (414). */
  source: FactorySourceRecord;
  /**
   * The folder the build's files were read from: the registered folder for the working tree,
   * the copy of the commit for a branch. A poll trigger's command runs here (docs/execution.md).
   */
  root: string;
}

/** A factory's files, read and validated, with the machine config they were read with. */
export interface LoadedFactory {
  /** The digest a task's copy is kept under; absent for a factory read from its files. */
  digest?: string;
  config: MachineConfig;
  validated: EffectiveFactory;
  diagnostics: Diagnostic[];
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
  /** The digest new tasks record, and the one of every task that runs on this build (decision 256). */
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
      leaseTtlMs: options.leaseTtlMs,
      cancelPollMs: options.cancelPollMs,
      commands: options.commands,
      defaultHarnessType: options.defaultHarnessType,
      changeLimits: options.changeLimits,
      chooseBranch: (ask) => options.chooseBranch(this, ask),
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
