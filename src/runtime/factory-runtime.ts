/**
 * One registered factory, validated and ready to run tasks: its store, driver, workspaces and
 * executor. `Runtime` (`runtime.ts`) builds these; everything that is per factory and not per
 * machine is wired here.
 */
import type { CommandEnvRule } from "../exec/command-env.js";
import {
  Executor,
  type ExecutorOptions,
  type StepInfo,
} from "../exec/executor.js";
import type { CommandQueue } from "../exec/queue-types.js";
import type { Store } from "../exec/store.js";
import type {
  AgentDriver,
  Diagnostic,
  EffectiveFactory,
  SessionTable,
} from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { GitWorktreeWorkspaces } from "../registry/worktrees.js";
import type { Identities } from "../identity/tokens.js";
import type { ReviewPolicy } from "../review/policy.js";

/** What one build of a factory is made of: its files, its store, its driver and its workspaces. */
export interface FactoryRuntimeBuild {
  entry: RegisteredFactory;
  effective: EffectiveFactory;
  store: Store;
  driver: AgentDriver;
  /** Warnings from validation and the capability check. */
  warnings: Diagnostic[];
  workspaces: GitWorktreeWorkspaces;
  options: FactoryRuntimeOptions;
}

/** Options of a `FactoryRuntime`, passed on to its executor. */
export interface FactoryRuntimeOptions {
  leaseTtlMs?: number;
  env?: NodeJS.ProcessEnv;
  review?: ReviewPolicy;
  /** The machine's rule for the environment of check and `openIf` commands (docs/config.md). */
  commands?: CommandEnvRule;
  /** This machine's named GitHub identities, for a delivering stage's `x-ofs.deliver.as`. */
  identities?: Identities;
  /**
   * The machine's queue of heavy commands (`limits.queues`, docs/execution.md), shared by every
   * process of one `$OFS_HOME`.
   */
  queue?: CommandQueue;
  /** Digest of the factory as its files resolve, before this machine's roles (decision 256). */
  digest: string;
  /** The digest of the factory's files as they are now, read again (decision 260). */
  fresh: () => Promise<string>;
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

  constructor(build: FactoryRuntimeBuild) {
    const { entry, effective, store, driver, warnings, workspaces, options } =
      build;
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
      queue: options.queue,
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
    this.executor = new Executor(executorOptions);
  }

  /** Called after every committed step of any task of this factory. Returns the unsubscribe function. */
  onStep(listener: (info: StepInfo) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
