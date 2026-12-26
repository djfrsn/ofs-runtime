/**
 * The read functions of the runtime API, in a module with no write path: it imports no executor,
 * driver, runner, `Runtime` or human-only module. `api.ts` re-exports everything here.
 *
 * Each function takes a `StoreSource`: the read-write `Runtime`, or a `ReadHome`, which opens
 * every state store and `runtime.db` read-only and so cannot change `$OFS_HOME` (the control
 * room, `ofs ui`, is built on it).
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import type { OfsEvent } from "../exec/events.js";
import { gateNoteView } from "../exec/gate-note.js";
import { taskTimes, type TaskTimes, type TimesOptions } from "../exec/times.js";
import { runningTurnOf } from "../exec/times-running.js";
import { factoryPaths, ofsHome } from "../exec/home.js";
import {
  Store,
  StoreSchemaError,
  type RawEventRow,
  type TaskStatus,
} from "../exec/store.js";
import { verifyTaskState, type TaskVerification } from "../exec/verify.js";
import {
  readConfig,
  type MachineConfig,
  type RegisteredFactory,
} from "../registry/config.js";
import { viewedSourceFolder } from "../registry/git.js";
import { readMachineStatus, type MachineStatus } from "./machine-status.js";
import {
  allStores,
  answerableGates,
  factoryRef,
  gateSummary,
  locateTask,
  noTaskNamed,
  storedLabels,
  storedTicket,
  storeOf,
  taskNamed,
  taskSummary,
  type FactoryRef,
  type GateSummary,
  type StoreSource,
  type TaskSummary,
} from "./records.js";
import {
  taskDetail,
  type TaskDetail,
  type TaskDetailOptions,
} from "./task-detail.js";
import { liveWork } from "./task-work.js";

export type { GateSummary, StoreSource, TaskSummary } from "./records.js";
export { withTaskDecisions, type TaskDetail } from "./task-detail.js";

export interface FactorySummary {
  id: string;
  name: string;
  path: string;
  /**
   * Where new tasks read the factory from, when it is a branch (`source.branch`, 414);
   * absent for the working tree.
   */
  source?: { branch: string };
  /** Tasks per status. */
  tasks: Record<TaskStatus, number>;
  openGates: number;
}

/** Registered factories with task counts and open gates. */
export function listFactories(runtime: StoreSource): FactorySummary[] {
  return allStores(runtime).map(({ entry, store }) => {
    const tasks: FactorySummary["tasks"] = {
      queued: 0,
      running: 0,
      waiting_gate: 0,
      waiting_retry: 0,
      completed: 0,
      failed: 0,
      cancelled: 0,
    };
    for (const t of store.listTasks()) tasks[t.status] += 1;
    const summary: FactorySummary = {
      id: entry.id,
      name: entry.name,
      path: entry.path,
      tasks,
      openGates: answerableGates(store).length,
    };
    if (entry.source !== undefined) summary.source = { ...entry.source };
    return summary;
  });
}

/**
 * Tasks of one factory (when `factory` is given) or of every factory, oldest first. `ticket`
 * keeps only the tasks that carry exactly that ticket key (`ofs tasks --ticket`); several tasks
 * may carry one key, and all of them are listed.
 */
export function listTasks(
  runtime: StoreSource,
  filter: {
    factory?: RegisteredFactory;
    status?: TaskSummary["status"];
    ticket?: string;
  } = {},
): TaskSummary[] {
  const out: TaskSummary[] = [];
  for (const { entry, store } of allStores(runtime)) {
    if (filter.factory && filter.factory.id !== entry.id) continue;
    const { status, ticket } = filter;
    const tasks = store.listTasks({ status, ticket });
    out.push(...tasks.map((t) => taskSummary(entry, t, store)));
  }
  return out.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/**
 * One task, looked up across every registered factory by its id or its ticket key (decision
 * 403). `transcriptCost: false` leaves out the transcript-based cost.
 */
export function getTask(
  runtime: StoreSource,
  named: string,
  options: TaskDetailOptions = {},
): TaskDetail {
  const { entry, store, task } = locateTask(runtime, named);
  return taskDetail(entry, store, task, options);
}

/**
 * Open gates of every registered factory, oldest first, each with its task's ticket key and name
 * and the note that stands on it.
 */
export function listOpenGates(runtime: StoreSource): GateSummary[] {
  const out: GateSummary[] = [];
  for (const { entry, store } of allStores(runtime)) {
    for (const gate of answerableGates(store)) {
      const now = store.now();
      out.push(
        gateSummary(
          entry,
          gate,
          now,
          storedLabels(store, gate.taskId),
          gateNoteView(store, gate, now),
        ),
      );
    }
  }
  return out.toSorted((a, b) => a.openedAt.localeCompare(b.openedAt));
}

/** A task's event log, its id (a reader may have named it by ticket key) and its factory. */
interface TaskLog {
  factory: FactoryRef;
  taskId: string;
  events: OfsEvent[];
}

/** A page of a task's stored events, and how many it has in all. */
interface TaskEventsPage {
  factory: FactoryRef;
  rows: RawEventRow[];
  total: number;
}

/** factory.yaml's `repositories`, as a list (entries are checked one by one). */
const repositoriesSchema = z.object({ repositories: z.array(z.unknown()) });

/** A `repositories` entry with an owner and a name. */
const repoNameSchema = z.object({ owner: z.string(), name: z.string() });

/** The task's event log, in order. The task is named by its id or by its ticket key. */
export function readTaskLog(runtime: StoreSource, named: string): TaskLog {
  const { entry, store, task } = locateTask(runtime, named);
  return {
    factory: factoryRef(entry),
    taskId: task.id,
    events: store.events(task.id),
  };
}

/** The clock, and what goes on now, for a report of where the task's time went. */
export function timesNow(
  store: Store,
  taskId: string,
): TimesOptions & { now: number } {
  const lease = store.leaseOwner(taskId);
  const now = store.now();
  const options: TimesOptions & { now: number } = { now };
  const running = runningTurnOf(lease, store.liveTurns(taskId), now);
  if (running !== undefined) options.running = running;
  if (lease !== undefined && lease.expiresAt > now)
    options.live = liveWork(
      store.paths.home,
      { factoryId: store.factoryId, taskId },
      now,
    );
  return options;
}

/**
 * Where the task's time went, from its log, its stored turns and the turn a runner is running at
 * this moment (docs/cli.md, `ofs show --times`), with the task's own id and its ticket key: the
 * caller may have named it by that key, and the report says which task it got (decision
 * 403). A turn is running only while the runner that recorded it still holds the task's
 * lease: a record left by a runner that died is not one (`times-running.ts`, 394).
 *
 * The lease, the record and the log are read in one snapshot of the store, so a task that is
 * running cannot be read as one turn's tool calls beside the next turn's start. The clock is read
 * inside that snapshot, after its first read has fixed it, so the moment of the report is never
 * before the state the report describes. While a runner has the task, the machine says what the
 * log cannot yet: that a check runs, or waits for its place (`task-work.ts`).
 */
export function readTaskTimes(
  runtime: StoreSource,
  named: string,
): TaskTimes & { taskId: string; ticket?: string } {
  // The store is read by the task's own id: `named` may be its ticket key.
  const { store, task } = locateTask(runtime, named);
  return store.snapshot(() => {
    const events = store.events(task.id);
    const turns = store.turns(task.id);
    const options = timesNow(store, task.id);
    const out = { taskId: task.id, ...taskTimes(events, turns, options) };
    return task.ticket === undefined ? out : { ...out, ticket: task.ticket };
  });
}

/** A page of a task's events as stored (raw JSON text), after `afterSeq`, at most `limit`. */
export function readTaskEventsPage(
  runtime: StoreSource,
  named: string,
  options: { afterSeq?: number; limit?: number } = {},
): TaskEventsPage {
  const { entry, store, task } = locateTask(runtime, named);
  return {
    factory: factoryRef(entry),
    rows: store.rawTaskEvents(task.id, options),
    total: store.countTaskEvents(task.id),
  };
}

// ---------------------------------------------------------------------------
// Verifying the tables against the log
// ---------------------------------------------------------------------------

/** One task's tables compared with its log, with the factory it belongs to and its ticket key. */
export interface TaskVerificationResult extends TaskVerification {
  factory: FactoryRef;
  /** The ticket key of the task, beside its id; absent when it carries none. */
  ticket?: string;
}

/** The result for one task of one store, with its ticket key (`ofs run --ticket`). */
function verified(
  entry: RegisteredFactory,
  store: Store,
  taskId: string,
): TaskVerificationResult {
  const out: TaskVerificationResult = {
    factory: factoryRef(entry),
    ...verifyTaskState(store, taskId),
  };
  const ticket = storedTicket(store, taskId);
  if (ticket !== undefined) out.ticket = ticket;
  return out;
}

/**
 * One task's cache tables compared with the state its events lead to. Looked up across every
 * registered factory, or in `factory` when one is given. The task is named by its id or by a
 * ticket key only one task carries (decision 403). Reads only.
 */
export function verifyTask(
  runtime: StoreSource,
  named: string,
  options: { factory?: RegisteredFactory } = {},
): TaskVerificationResult {
  const entry = options.factory;
  if (entry !== undefined) {
    // One factory was chosen: the name is resolved in its store alone, and a refusal says so. A
    // factory registered and never run has no store, so it holds no task of any name.
    const store = storeOf(runtime, entry);
    const where = `${entry.name} (${entry.id})`;
    if (store === undefined) throw noTaskNamed(named, where);
    return verified(entry, store, taskNamed(store, named, where).id);
  }
  const hit = locateTask(runtime, named);
  return verified(hit.entry, hit.store, hit.task.id);
}

/** Every task of one factory, or of every registered factory, in creation order. Reads only. */
export function verifyTasks(
  runtime: StoreSource,
  filter: { factory?: RegisteredFactory } = {},
): TaskVerificationResult[] {
  const out: TaskVerificationResult[] = [];
  for (const { entry, store } of allStores(runtime)) {
    if (filter.factory && filter.factory.id !== entry.id) continue;
    // Each result names the task as `ofs verify <task>` does: its id with its ticket key.
    for (const task of store.listTasks())
      out.push(verified(entry, store, task.id));
  }
  return out;
}

// ---------------------------------------------------------------------------
// The read-only home
// ---------------------------------------------------------------------------

/** Why a registered factory's store cannot be read. */
export interface StoreProblem {
  kind: "missing" | "schema" | "identity" | "error";
  message: string;
}

export interface ReadHomeOptions {
  /** Environment that decides `$OFS_HOME`. Default `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Clock in ms (gate ages, liveness of the runner). Default `Date.now`. */
  now?: () => number;
}

/**
 * `$OFS_HOME` opened for reading only: the machine config, each registered factory's state store
 * (opened with `Store.openReadOnly`), and `runtime.db`. Creates no folder or file of its own and
 * writes nothing; see `Store.openReadOnly` for what SQLite itself does with `-shm` and `-wal`.
 *
 * `factories()` lists only the factories whose store can be read; `problems()` names the others.
 */
export class ReadHome implements StoreSource {
  readonly env: NodeJS.ProcessEnv;
  readonly now: () => number;
  private readonly stores = new Map<string, Store>();
  private readonly failed = new Map<string, StoreProblem>();
  private configCache: { mtimeMs: number; config: MachineConfig } | undefined;
  private readonly repoCache = new Map<
    string,
    { file: string; mtimeMs: number; repos: string[] }
  >();

  constructor(options: ReadHomeOptions = {}) {
    this.env = options.env ?? process.env;
    this.now = options.now ?? Date.now;
  }

  get home(): string {
    return ofsHome(this.env);
  }

  /** The machine config (re-read when the file changes). */
  config(): MachineConfig {
    const file = join(this.home, "config.yaml");
    const mtimeMs = existsSync(file) ? statSync(file).mtimeMs : -1;
    if (!this.configCache || this.configCache.mtimeMs !== mtimeMs)
      this.configCache = { mtimeMs, config: readConfig(this.env) };
    return this.configCache.config;
  }

  /** Every registered factory, readable or not. */
  registered(): RegisteredFactory[] {
    return this.config().factories;
  }

  /** Registered factories whose state store opens read-only (a factory never run has none yet). */
  factories(): RegisteredFactory[] {
    return this.registered().filter(
      (entry) => this.tryStore(entry) !== undefined,
    );
  }

  /** Registered factories whose store cannot be read, with the reason. */
  problems(): Array<{ entry: RegisteredFactory; problem: StoreProblem }> {
    return this.registered().flatMap((entry) => {
      this.tryStore(entry);
      const problem = this.failed.get(entry.id);
      return problem ? [{ entry, problem }] : [];
    });
  }

  store(entry: RegisteredFactory): Store {
    const store = this.tryStore(entry);
    if (!store)
      throw new Error(
        this.failed.get(entry.id)?.message ??
          `the state store of ${entry.name} cannot be read`,
      );
    return store;
  }

  /**
   * The store for a lookup of a task of this factory: **undefined** when the factory has no state
   * yet (no task was ever created in it, so it holds no task of any name), and a throw when it
   * has state that cannot be read — another version's schema, an entry that does not match its
   * state, an I/O error. A reader must not turn those into "no such task" (`storeOf`).
   */
  storeOrNone(entry: RegisteredFactory): Store | undefined {
    const store = this.tryStore(entry);
    if (store !== undefined) return store;
    if (this.failed.get(entry.id)?.kind === "missing") return undefined;
    return this.store(entry);
  }

  /** The store, or undefined (the reason is kept for `problems()`). A missing store is tried again on the next call. */
  tryStore(entry: RegisteredFactory): Store | undefined {
    const open = this.stores.get(entry.id);
    if (open) return open;
    const paths = factoryPaths(
      { name: entry.name, root: entry.path },
      this.env,
    );
    if (paths.id !== entry.id) {
      this.failed.set(entry.id, {
        kind: "identity",
        message: `the registry entry of ${entry.name} does not match its state (${entry.id}); run: ofs register ${entry.path}`,
      });
      return undefined;
    }
    if (!existsSync(paths.stateDb)) {
      this.failed.set(entry.id, {
        kind: "missing",
        message: `${entry.name} has no state yet: no task has been created in it`,
      });
      return undefined;
    }
    try {
      const store = Store.openReadOnly(paths, { now: this.now });
      this.stores.set(entry.id, store);
      this.failed.delete(entry.id);
      return store;
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.failed.set(entry.id, {
        kind: error instanceof StoreSchemaError ? "schema" : "error",
        message,
      });
      return undefined;
    }
  }

  /**
   * `owner/name` of each repository the factory's factory.yaml declares, from its source: the
   * working tree, or a branch's commit as last fetched (417). Read, not validated; empty when
   * unreadable or when that commit is not copied yet.
   */
  repositories(entry: RegisteredFactory): string[] {
    const folder = viewedSourceFolder(entry, this.env);
    if (folder === undefined) return [];
    const file = join(folder, "factory.yaml");
    let mtimeMs: number;
    try {
      mtimeMs = statSync(file).mtimeMs;
    } catch {
      return [];
    }
    const cached = this.repoCache.get(entry.id);
    if (cached?.file === file && cached.mtimeMs === mtimeMs)
      return cached.repos;
    let repos: string[] = [];
    try {
      const data = repositoriesSchema.safeParse(
        parse(readFileSync(file, "utf8")),
      );
      if (data.success) {
        repos = data.data.repositories.flatMap((r) => {
          const repo = repoNameSchema.safeParse(r);
          return repo.success ? [`${repo.data.owner}/${repo.data.name}`] : [];
        });
      }
    } catch {
      repos = [];
    }
    this.repoCache.set(entry.id, { file, mtimeMs, repos });
    return repos;
  }

  /** Run slots in use and who waits for one, and whether an `ofs start` process is alive. */
  machine(): MachineStatus {
    return readMachineStatus(this.env, { now: this.now });
  }

  close(): void {
    for (const store of this.stores.values()) store.close();
    this.stores.clear();
  }
}

/** Opens `$OFS_HOME` read-only. Close it when done. */
export function openReadHome(options: ReadHomeOptions = {}): ReadHome {
  return new ReadHome(options);
}
