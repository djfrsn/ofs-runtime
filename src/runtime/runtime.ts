/**
 * Runtime assembly: the machine config, the registry, and per registered factory its state
 * store, agent driver, workspaces and executor. One `Runtime` serves every factory on the
 * machine; each factory keeps its own store, sessions and workspaces.
 */
import {
  factoryDigest,
  factorySource,
  keepFactory,
} from "../exec/factory-digest.js";
import { ofsHome } from "../exec/home.js";
import { Store, type StoreOptions } from "../exec/store.js";
import type { AdapterConfig } from "../harness/adapters.js";
import type { AcpAgentDriverOptions } from "../harness/driver.js";
import type { HarnessEventListener } from "../harness/events.js";
import type { PermissionPolicy } from "../harness/permissions.js";
import {
  turnLimits,
  type AgentDriver,
  type EffectiveFactory,
  type SessionTable,
} from "../model/types.js";
import {
  ConfigReader,
  componentSourceOptions,
  type MachineConfig,
  type RegisteredFactory,
} from "../registry/config.js";
import type {
  BranchCommit,
  ReadOptions,
  SourceRead,
} from "../registry/factory-source.js";
import { findCheckout, findFactory } from "../registry/registry.js";
import type { ForgeFetch } from "../identity/forge.js";
import type { BuildPool } from "./build-pool.js";
import { openMachine } from "./locked.js";
import type { MachineState, MachineTiming } from "./machine.js";
import type { CheckedSnapshots } from "../registry/snapshot-check.js";
import { FactoryNotRunnableError, withFolder } from "./not-runnable.js";
import type { Titles } from "./title.js";
// Types only: the class is loaded when a factory is built, as the executor is (373).
import type {
  BuildUse,
  TaskBuildUse,
  DriverApart,
  FactoryRuntime,
  FactoryRuntimeOptions,
  LoadedFactory,
} from "./factory-runtime.js";

export type { FactoryRuntime } from "./factory-runtime.js";
export { FactoryNotRunnableError } from "./not-runnable.js";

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
  /**
   * Whether a small model writes the title of a task nobody named (`title.ts`) and sorts complaints
   * (`sort-complaints.ts`). Default: only without a `driverFactory`, since a script that plays a
   * task's agents expects the turns of the task. */
  titles?: boolean;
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
  /** One line about the machine config a person should see. Default: standard error. */
  onNotice?: (line: string) => void;
}

export class Runtime {
  readonly env: NodeJS.ProcessEnv;
  /** The one request an App identity makes; `ofs doctor` makes it too (docs/delivery.md). */
  readonly forge: ForgeFetch | undefined;
  readonly cwd: string;
  readonly pollMs: number;
  /** Whether a small model may be asked beside the tasks' work (`titles`). */
  readonly asksSmallModel: boolean;
  readonly machine: MachineState;
  /** Reads the machine config, and says when the file cannot be used. */
  readonly configFile: ConfigReader;
  private readonly options: RuntimeOptions;
  private readonly stores = new Map<string, Store>();
  /** The builds of each factory and source of its files, by `buildKey` (414, decision 260). */
  private pool: BuildPool<FactoryRuntime> | undefined;
  /** The last `use` of each build key: one at a time reads the files and rebuilds. */
  private readonly using = new Map<string, Promise<FactoryRuntime>>();
  /**
   * The copies of commits this runtime verified, with the state of each folder then: a task start
   * or a poll verifies a copy's contents again only when its folder changed (427).
   */
  private readonly snapshots: CheckedSnapshots = new Map();
  /** The titles being written, loaded with the first task that wants one. */
  private titles: Promise<Titles> | undefined;

  constructor(options: RuntimeOptions = {}) {
    this.options = options;
    this.asksSmallModel = options.titles ?? options.driverFactory === undefined;
    this.env = options.env ?? process.env;
    this.forge = options.forge;
    this.cwd = options.cwd ?? process.cwd();
    this.pollMs = options.pollMs ?? 500;
    this.machine = openMachine(this.env, options.timing);
    this.configFile = new ConfigReader(this.env, options.onNotice);
  }

  get home(): string {
    return ofsHome(this.env);
  }

  /**
   * The machine config, read fresh. While the file is invalid this is the last valid one this
   * process read, so an edit caught half-way stops no task; without one the error is thrown.
   */
  config(): MachineConfig {
    return this.configFile.read();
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
   * Where the factory's files are read from (414): for an existing task (`taskId`) the source
   * its log records, for a new task the setting as it is now (`read`: a remote-tracking branch is
   * fetched unless `fetch: false`; `withState: false` leaves out the working tree's git state). A
   * source that cannot be read refuses the factory.
   */
  async source(
    entry: RegisteredFactory,
    taskId?: string,
    read: ReadOptions = {},
  ): Promise<SourceRead> {
    // Loaded here: reading the state of a task needs no git source (373).
    const sources = await import("../registry/factory-source.js");
    try {
      return taskId === undefined
        ? await sources.readSource(entry, this.env, {
            ...read,
            checked: this.snapshots,
          })
        : await sources.readTaskSource(
            entry,
            factorySource(this.store(entry), taskId),
            this.env,
            this.snapshots,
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
    const from =
      read ?? (await this.source(entry, undefined, { withState: false }));
    const key = buildKey(entry, from);
    const pool = await this.builds();
    const build = async () =>
      this.assemble(entry, await this.load(entry, from));
    return pool.get(key) ?? pool.newest(key, build());
  }

  /** The digest of the factory's files now (the source of `taskId`, or a new task's), with a copy kept; builds no driver. */
  async freshDigest(
    entry: RegisteredFactory,
    taskId?: string,
  ): Promise<string> {
    const read = await this.source(entry, taskId, { withState: false });
    const { validated } = await this.load(entry, read);
    return keepFactory(this.store(entry), validated);
  }

  /**
   * A build of the factory's files as they are now, for a new task or a poll (decision 260): the
   * newest build when its digest is the files', else a new build, which becomes the newest. A
   * replaced build stays open while runs use it and is closed when the last one ends. The files
   * are read from the setting a new task uses (414), at the commit `at` when a selection already
   * resolved the branch.
   */
  async use(entry: RegisteredFactory, at?: BranchCommit): Promise<BuildUse> {
    // Before the source is read: the key is held in the same step in which it is known.
    const pool = await this.builds();
    const read = await this.source(entry, undefined, { at });
    const key = buildKey(entry, read);
    // Held until the run is done: releasing idle builds leaves this key's build alone.
    pool.hold(key);
    const next = (this.using.get(key) ?? Promise.resolve(undefined))
      .catch(() => undefined)
      .then(async () => {
        const build = await this.current(entry, key, read);
        pool.use(build);
        return build;
      });
    this.using.set(key, next);
    let build: FactoryRuntime;
    try {
      build = await next;
    } catch (error) {
      pool.drop(key);
      throw error;
    } finally {
      // Settled, the chain holds nothing a later `use` must wait for: no build is kept by it.
      if (this.using.get(key) === next) this.using.delete(key);
    }
    let ended = false;
    return {
      build,
      source: read.record,
      root: read.root,
      done: async () => {
        if (ended) return;
        ended = true;
        pool.drop(key);
        await pool.unuse(key, build);
      },
    };
  }

  /**
   * A build of the factory the task runs under, from the task's own copy of it, for one run. No
   * file of the factory is read. Tasks of the same copy share the build while one of them runs.
   * Without a copy this version can read it throws, and an unfinished task's log says so, once.
   */
  async useFor(
    entry: RegisteredFactory,
    taskId: string,
  ): Promise<TaskBuildUse> {
    const { ownFactory, useCopy } = await import("./task-copy.js");
    const pool = await this.builds();
    const copy = ownFactory(this.store(entry), taskId, entry.path);
    return useCopy(pool, entry.id, copy, async (read) =>
      this.assemble(entry, { config: this.config(), ...read }),
    );
  }

  /** Closes the drivers of a prepared factory (stopping its agent processes); the next `prepare` builds new ones. */
  async release(entry: RegisteredFactory): Promise<void> {
    await this.pool?.release(entry.id, false);
  }

  /**
   * Closes the builds of a factory that no run holds now: a commit whose last task ended, and
   * the working tree's build between runs. A build a run uses is left alone.
   */
  async releaseIdle(entry: RegisteredFactory): Promise<void> {
    await this.pool?.release(entry.id, true);
  }

  /** Has a model title a task nobody named (`title.ts`), beside its work. Returns at once, never throws. */
  writeTitle(
    entry: RegisteredFactory,
    taskId: string,
    prepared?: FactoryRuntime,
  ): void {
    if (!this.asksSmallModel) return;
    this.titles ??= import("./title.js").then((m) => new m.Titles(this));
    void this.titles
      .then((all) => all.write({ entry, taskId, prepared }))
      .catch(() => undefined);
  }

  /** Waits until no title is being written any more. */
  async titlesWritten(): Promise<void> {
    await (await this.titles)?.settle();
  }

  /** Stops every agent process this runtime started; the stores stay open. */
  async closeAgents(): Promise<void> {
    const titles = this.titles?.then((all) => all.stop());
    await Promise.all([this.pool?.close(), titles]);
  }

  async close(): Promise<void> {
    await this.closeAgents();
    for (const store of this.stores.values()) store.close();
    this.stores.clear();
    this.machine.close();
  }

  /** The pool of builds, made with the first build: a command that reads state keeps none (373). */
  private async builds(): Promise<BuildPool<FactoryRuntime>> {
    const { BuildPool } = await import("./build-pool.js");
    // After the load, in one step: two first builds at once share one pool.
    this.pool ??= new BuildPool<FactoryRuntime>();
    return this.pool;
  }

  /** The newest build when the files are still the ones it was built from, else a new build. */
  private async current(
    entry: RegisteredFactory,
    key: string,
    read: SourceRead,
  ): Promise<FactoryRuntime> {
    const pool = await this.builds();
    const newest = await pool.get(key)?.catch(() => undefined);
    if (newest === undefined) return this.prepare(entry, read);
    const loaded = await this.load(entry, read);
    if (factoryDigest(loaded.validated) === newest.digest) return newest;
    // The files changed since the newest build: it is kept only for the runs that use it.
    await pool.replace(key, newest);
    return pool.newest(key, this.assemble(entry, loaded));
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
        offline: read.offline === true,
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
    await withFolder(entry, validated, read.root);
    return { config, validated, diagnostics };
  }

  /**
   * Builds the driver and executor of a validated factory, after the machine's checks. A copy of it
   * is kept for the tasks that will run under it, and its commands run the kept files.
   */
  private async assemble(
    entry: RegisteredFactory,
    { config, validated: read, digest: copied, diagnostics }: LoadedFactory,
  ): Promise<FactoryRuntime> {
    const assembly = await import("./assembly.js");
    const store = this.store(entry);
    // The factory's own files, before this machine's roles. A copy keeps the digest its tasks
    // recorded: an earlier version may have written it with less in it than this one would.
    const digest = copied ?? keepFactory(store, read);
    const validated = assembly.onKeptFolder(store, read);
    const { adapters, mappings, effective, checkUnder, policy, problems } =
      assembly.checkOnMachine(validated, config, this.env);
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

    const context: DriverContext = {
      factory: effective,
      entry,
      sessions: store.sessions,
      adapters,
      policy,
      env: this.env,
    };
    if (this.options.onHarnessEvent)
      context.onEvent = this.options.onHarnessEvent;
    const createDriver = (sessions: SessionTable, apart?: DriverApart) => {
      const own = assembly.keptApart({ ...context, sessions }, apart);
      if (this.options.driverFactory) return this.options.driverFactory(own);
      const driverOptions: AcpAgentDriverOptions = {
        adapters: own.adapters,
        sessions,
        policy: own.policy,
        env: this.env,
        // Turns that belong to no stage (a judge) carry no limits of their own: the
        // factory's defaults are the driver's (docs/harness.md).
        turnLimits: turnLimits(assembly.factoryDefaults(effective).turn),
        prices: config.prices,
        previousCost: assembly.previousCostIn(store),
      };
      if (context.onEvent) driverOptions.onEvent = context.onEvent;
      return new assembly.AcpAgentDriver(driverOptions);
    };
    const driver = createDriver(store.sessions);
    const workspaces = new assembly.GitWorktreeWorkspaces({
      checkoutFor: (repo) => findCheckout(this.config(), repo),
    });
    const runtimeOptions: FactoryRuntimeOptions = {
      executorClass: (await import("../exec/executor.js")).Executor,
      digest,
      review: assembly.reviewPolicyFor(mappings, validated, adapters),
      // Read again for each turn: an edit of the roles applies to a task that runs.
      roles: assembly.rolesReader({
        validated,
        adapters,
        env: this.env,
        built: config,
        config: () => this.config(),
        check: checkUnder,
        unusable: (why) => this.configFile.problem(entry.id, why),
      }),
      // Its commands see the fixed list and the names this machine passes through (docs/config.md).
      commands: { parent: this.env, pass: config.commands.env.pass },
      ...assembly.ofMachine(config, this.env, this.forge, this.options.timing),
      changeLimits: assembly.changeLimitsOf(entry, config, this.env),
      chooseBranch: (on, ask) => assembly.chooseBranch(this, on, ask),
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

/** The key of a build: the factory and the source of its files, `worktree` or a commit (414). */
function buildKey(entry: RegisteredFactory, read: SourceRead): string {
  // A build validated offline is not one a run may use.
  return `${entry.id}\n${read.key}${read.offline ? "\noffline" : ""}`;
}

/** Opens the runtime for this machine (`$OFS_HOME` from `env`). Close it when done. */
export function openRuntime(options: RuntimeOptions = {}): Runtime {
  return new Runtime(options);
}
