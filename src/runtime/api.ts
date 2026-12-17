/**
 * The runtime API for reading state and starting work: list factories, tasks and open gates,
 * read a task's log, start (or queue) a task, and continue one. Every function returns plain
 * records.
 *
 * This module never answers a gate, cancels or retries a task: those act for the human and live
 * in `human.ts`, which this module does not import, so an MCP server built on this API cannot
 * reach them.
 */
import type { OfsEvent, RiskTier } from '../exec/events.js';
import { taskWorkspacePath } from '../exec/home.js';
import { taskWorktrees, type TaskWorktree } from '../registry/worktrees.js';
import type { EffectiveFactory, Scope } from '../model/types.js';
import { selectFactory } from '../registry/registry.js';
import type { RegisteredFactory } from '../registry/config.js';
import {
  allStores,
  answerableGates,
  LookupError,
  factoryRef,
  gateSummary,
  locateTask,
  taskDetail,
  taskSummary,
  type FactoryRef,
  type GateSummary,
  type TaskDetail,
  type TaskSummary,
} from './records.js';
import { lastSeq, runTask, type RunHooks, type TaskOutcome } from './run.js';
import type { Runtime } from './runtime.js';

export type { FactoryRef, GateSummary, TaskDetail, TaskSummary } from './records.js';
export type { RunHooks } from './run.js';

export interface FactorySummary {
  id: string;
  name: string;
  path: string;
  /** Tasks per status. */
  tasks: Record<'queued' | 'running' | 'waiting_gate' | 'completed' | 'failed' | 'cancelled', number>;
  openGates: number;
}

export interface RunSummary {
  factory: FactoryRef;
  taskId: string;
  status: TaskSummary['status'];
  failureReason?: string;
  openGates: GateSummary[];
  /** True when another process ran the task and this call only followed its log. */
  followed: boolean;
  /** The task's git worktrees (branch, base and head commits), to find the result. */
  repositories: TaskWorktree[];
}

function runSummary(runtime: Runtime, out: TaskOutcome): RunSummary {
  const now = runtime.store(out.factory).now();
  const summary: RunSummary = {
    factory: factoryRef(out.factory),
    taskId: out.taskId,
    status: out.status,
    openGates: out.openGates.map((g) => gateSummary(out.factory, g, now)),
    followed: out.followed,
    repositories: taskWorktrees(taskWorkspacePath(runtime.store(out.factory).paths, out.taskId)),
  };
  if (out.failureReason !== undefined) summary.failureReason = out.failureReason;
  return summary;
}

/** Registered factories with task counts and open gates. */
export function listFactories(runtime: Runtime): FactorySummary[] {
  return allStores(runtime).map(({ entry, store }) => {
    const tasks: FactorySummary['tasks'] = { queued: 0, running: 0, waiting_gate: 0, completed: 0, failed: 0, cancelled: 0 };
    for (const t of store.listTasks()) tasks[t.status] += 1;
    return { id: entry.id, name: entry.name, path: entry.path, tasks, openGates: answerableGates(store).length };
  });
}

/** The factory a command acts on (`factory`: name, id or path; else the runtime's current directory decides). */
export function chooseFactory(runtime: Runtime, factory?: string): Promise<RegisteredFactory> {
  return selectFactory({ ...(factory !== undefined ? { factory } : {}), cwd: runtime.cwd, env: runtime.env });
}

/** Tasks of one factory (when `factory` is given) or of every factory, oldest first. */
export function listTasks(runtime: Runtime, filter: { factory?: RegisteredFactory; status?: TaskSummary['status'] } = {}): TaskSummary[] {
  const out: TaskSummary[] = [];
  for (const { entry, store } of allStores(runtime)) {
    if (filter.factory && filter.factory.id !== entry.id) continue;
    const tasks = filter.status !== undefined ? store.listTasks({ status: filter.status }) : store.listTasks();
    out.push(...tasks.map((t) => taskSummary(entry, t)));
  }
  return out.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** One task, looked up across every registered factory. */
export function getTask(runtime: Runtime, taskId: string): TaskDetail {
  const { entry, store, task } = locateTask(runtime, taskId);
  return taskDetail(entry, store, task);
}

/** Open gates of every registered factory, oldest first. */
export function listOpenGates(runtime: Runtime): GateSummary[] {
  const out: GateSummary[] = [];
  for (const { entry, store } of allStores(runtime)) {
    for (const gate of answerableGates(store)) out.push(gateSummary(entry, gate, store.now()));
  }
  return out.sort((a, b) => a.openedAt.localeCompare(b.openedAt));
}

/** The task's event log, in order. */
export function readTaskLog(runtime: Runtime, taskId: string): { factory: FactoryRef; events: OfsEvent[] } {
  const { entry, store } = locateTask(runtime, taskId);
  return { factory: factoryRef(entry), events: store.events(taskId) };
}

/** Every stage name of the blueprint, nested scopes included, in declaration order. */
function stageNames(factory: EffectiveFactory): string[] {
  const out: string[] = [];
  const walk = (scope: Scope) => {
    for (const stage of Object.values(scope.stages)) {
      out.push(stage.name);
      if (stage.kind === 'scope') walk(stage.scope);
    }
  };
  if (factory.blueprint) walk(factory.blueprint.root);
  return out;
}

export interface StartOptions extends RunHooks {
  request: string;
  /** Factory name, id or path. Default: chosen from the runtime's current directory. */
  factory?: string;
  /** Start at this stage instead of the blueprint's start. */
  entryStage?: string;
  /** Only queue the task (a runtime process picks it up). */
  detach?: boolean;
  /** A declared risk tier for review stages (docs/review.md). It can raise the tier, never lower it. */
  risk?: RiskTier;
}

export interface StartResult {
  task: TaskSummary;
  /** Absent when the task was only queued. */
  outcome?: RunSummary;
}

/**
 * Creates a task and, unless `detach`, runs it in this process until it completes, fails or
 * waits at a gate. Refuses (with `FactoryNotRunnableError`) when the factory is not valid or
 * asks for something this machine cannot enforce.
 */
export async function startTask(runtime: Runtime, options: StartOptions): Promise<StartResult> {
  const entry = await chooseFactory(runtime, options.factory);
  const prepared = await runtime.prepare(entry);
  if (options.entryStage !== undefined && !stageNames(prepared.effective).includes(options.entryStage)) {
    throw new LookupError(`${options.entryStage} is not a stage of ${entry.name}; stages: ${stageNames(prepared.effective).join(', ')}`);
  }
  const task = prepared.executor.createTask(options.request, {
    ...(options.entryStage !== undefined ? { entryStage: options.entryStage } : {}),
    ...(options.risk !== undefined ? { risk: options.risk } : {}),
  });
  const summary = taskSummary(entry, task);
  if (options.detach) return { task: summary };
  const out = await runTask(runtime, prepared, task.id, options);
  return { task: taskSummary(entry, prepared.store.getTask(task.id) ?? task), outcome: runSummary(runtime, out) };
}

/**
 * Continues a task in this process: a queued task, one whose gate was answered, or one left
 * running by a process that died. A task waiting at an open gate stays there. Only events after
 * the call starts are reported.
 */
export async function continueTask(runtime: Runtime, taskId: string, hooks: RunHooks = {}): Promise<RunSummary> {
  const { entry, store } = locateTask(runtime, taskId);
  const prepared = await runtime.prepare(entry);
  const out = await runTask(runtime, prepared, taskId, hooks, lastSeq(store, taskId));
  return runSummary(runtime, out);
}

/** True when an `ofs start` process is alive on this `$OFS_HOME`. */
export function runtimeProcessAlive(runtime: Runtime): boolean {
  return runtime.machine.runtimeProcess()?.alive ?? false;
}
