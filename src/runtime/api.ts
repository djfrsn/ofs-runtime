/**
 * The runtime API for reading state and starting work: list factories, tasks and open gates,
 * read a task's log (all re-exported from `read.ts`), start (or queue) a task, and continue one.
 * Every function returns plain records.
 *
 * This module never answers a gate, cancels or retries a task: those act for the human and live
 * in `human.ts`, which this module does not import, so an MCP server built on this API cannot
 * reach them.
 */
import { deliveryToolRefusal } from "../deliver/entry.js";
import { resolveOnto, type OntoAsk } from "../deliver/onto.js";
import type { TaskOnto } from "../deliver/stack-types.js";
import { criteriaRefusal } from "../exec/criteria.js";
import type { TaskDescription } from "../exec/events/task.js";
import { gateNoteView } from "../exec/gate-note.js";
import { taskWorkspacePath } from "../exec/home.js";
import { waitFields } from "../exec/retry.js";
import { workEvents } from "../exec/rounds.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { TaskHold } from "../exec/hold-types.js";
import {
  loggedWorktrees,
  taskWorktrees,
  type TaskWorktree,
} from "../registry/task-worktrees.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { BranchCommit } from "../registry/factory-source.js";
import { TASK_ID_PATTERN } from "../exec/ids.js";
import {
  LookupError,
  factoryRef,
  gateSummary,
  locateTask,
  storedLabels,
  taskHolds,
  taskNamed,
  taskSummary,
  type FactoryRef,
  type GateSummary,
  type TaskSummary,
} from "./records.js";
import { chooseFactory } from "./choose-factory.js";
import { causeOf } from "./cause.js";
import { entryStageOf, refuseEntry, stagesOf } from "./entry-stage.js";
import { earlierWith, type EarlierTask } from "./earlier.js";
import { checkedNewTask, type NewTask } from "./new-task.js";
import { targetFor, targetOfParent } from "./task-target.js";
import { lastSeq, runTask, type RunHooks, type TaskOutcome } from "./run.js";
import { tidyResults } from "./old-results.js";
import type { FactoryRuntime, Runtime } from "./runtime.js";

export { chooseFactory };
export type { RunHooks } from "./run.js";
// The read functions (list factories, tasks and gates, read a task and its log) live in a module
// with no write path, so a read-only interface can import them without this module's run paths.
export * from "./read.js";

export interface RunSummary {
  factory: FactoryRef;
  taskId: string;
  /**
   * The ticket key of the task, beside its id: which slice of the plan the run was of
   * (`ofs run --ticket`, decision 403). Absent when the task carries none.
   */
  ticket?: string;
  /** The task's friendly name (`ofs run --name`). Absent when it has none. */
  name?: string;
  status: TaskSummary["status"];
  failureReason?: string;
  openGates: GateSummary[];
  /** True when another process ran the task and this call only followed its log. */
  followed: boolean;
  /** The task's git worktrees (branch, base and head commits), to find the result. */
  repositories: TaskWorktree[];
  /** What keeps the task where it is until a person acts (`TaskSummary.holds`). */
  holds?: TaskHold[];
  /** `waiting_retry`: when the task goes on, and what it waits for (`TaskSummary`). */
  retryDueAt?: string;
  waiting?: string;
}

function runSummary(runtime: Runtime, out: TaskOutcome): RunSummary {
  const store = runtime.store(out.factory);
  const now = store.now();
  // The gate a run stops at names the task's ticket key and name, as `ofs gates` does.
  const labels = storedLabels(store, out.taskId);
  const summary: RunSummary = {
    factory: factoryRef(out.factory),
    taskId: out.taskId,
    status: out.status,
    openGates: out.openGates.map((g) =>
      gateSummary(out.factory, g, now, labels, gateNoteView(store, g, now)),
    ),
    followed: out.followed,
    // Where the result is, with each branch as the task's log records it (decision 404).
    repositories: taskWorktrees(
      taskWorkspacePath(store.paths, out.taskId),
      loggedWorktrees(store, out.taskId),
    ),
  };
  if (labels.ticket !== undefined) summary.ticket = labels.ticket;
  if (labels.name !== undefined) summary.name = labels.name;
  if (out.failureReason !== undefined)
    summary.failureReason = out.failureReason;
  const task = store.getTask(out.taskId);
  const holds = task === undefined ? [] : taskHolds(store, task);
  if (holds.length > 0) summary.holds = holds;
  return task ? Object.assign(summary, waitFields(store, task)) : summary;
}

/** A task to be started, and where and how. */
export interface StartOptions extends NewTask, RunHooks {
  /** Factory name, id or path. Default: chosen from the runtime's current directory. */
  factory?: string | undefined;
  /** Only queue the task (a runner picks it up). */
  detach?: boolean | undefined;
  /** Called once, before the task runs, when a completed task carries the same ticket. */
  onEarlier?: (message: string) => void;
  /**
   * Called in the transaction that creates the task, with its id: what it writes is kept with the
   * task or not at all, and when it throws there is no task. For the runner's schedules.
   */
  onCreated?: (taskId: string) => void;
  /**
   * The factory a caller already chose (the MCP `start_task` chooses it before it starts the
   * task), with the commit its branch was read at when its declarations chose it: the task is
   * created from that entry, with its source setting as read then, on that commit, and nothing
   * is chosen or fetched again (417). `factory` is not read when this is given.
   */
  chosen?: { entry: RegisteredFactory; at?: BranchCommit | undefined };
}

/** The factory a new task is created in, chosen once: its branch is fetched before it chooses. */
async function chooseForTask(
  runtime: Runtime,
  factory?: string,
): Promise<NonNullable<StartOptions["chosen"]>> {
  const fetched = new Map<string, BranchCommit>();
  const entry = await chooseFactory(runtime, factory, fetched);
  return { entry, at: fetched.get(entry.id) };
}

export interface StartResult {
  task: TaskSummary;
  /** The newest completed task of this factory with the same ticket; absent when there is none. */
  earlier?: EarlierTask;
  /** Absent when the task was only queued. */
  outcome?: RunSummary;
}

/**
 * Creates a task and, unless `detach`, runs it in this process until it completes, fails or
 * waits at a gate. Refuses a field that is wrong (`NewTaskError`) before a factory is chosen, and
 * (with `FactoryNotRunnableError`) when the factory is not valid or asks for something this
 * machine cannot enforce.
 */
export async function startTask(
  runtime: Runtime,
  options: StartOptions,
): Promise<StartResult> {
  const described = checkedNewTask(options);
  const { entry, at } =
    options.chosen ?? (await chooseForTask(runtime, options.factory));
  // The factory as its files are now, also in a process that built it before (260), read from
  // the source the chosen entry names; the task records it (414). A branch whose
  // declarations chose the factory is not resolved again: the task is on that commit (417).
  const use = await runtime.use(entry, at);
  try {
    return await startOn(runtime, use.build, options, {
      ...described,
      factorySource: use.source,
    });
  } finally {
    await use.done();
  }
}

/**
 * The parent task `--onto` names: a **task id**, looked up across every registered factory so
 * that one of another factory is refused in those words, or a **ticket key**, which is resolved
 * in the factory this task starts in — the only factory a parent may belong to (decision 403).
 * A key several of its tasks carry refuses here and lists them.
 */
function ontoTask(
  runtime: Runtime,
  prepared: FactoryRuntime,
  parent: string,
): ReturnType<typeof locateTask> | undefined {
  const { entry, store } = prepared;
  if (!TASK_ID_PATTERN.test(parent)) {
    const task = taskNamed(store, parent, `${entry.name} (${entry.id})`);
    return { entry, store, task };
  }
  try {
    return locateTask(runtime, parent);
  } catch (error) {
    // An unknown id is "no such task": `resolveOnto` says it in the words of `--onto`.
    if (!(error instanceof LookupError)) throw error;
    return undefined;
  }
}

/**
 * The task `--onto` names, as the runtime records it, or a usage error that says why it cannot be
 * started on top of that one (docs/delivery.md). The parent's branch comes from the parent's own
 * `workspace.prepared`, never from a caller.
 */
function ontoFor(
  runtime: Runtime,
  prepared: FactoryRuntime,
  options: StartOptions,
  parent: string,
): TaskOnto {
  const located = ontoTask(runtime, prepared, parent);
  const ask: OntoAsk = {
    // The parent is named by its task id, also when the person named it by ticket key: the
    // record of this task says which task it is on top of, never the word that was typed.
    parent: located?.task.id ?? parent,
    factory: { id: prepared.entry.id, name: prepared.entry.name },
  };
  if (options.entryStage !== undefined) ask.entryStage = options.entryStage;
  if (located !== undefined) {
    ask.parentFactory = { id: located.entry.id, name: located.entry.name };
    ask.status = located.task.status;
    if (located.entry.id === prepared.entry.id) {
      ask.repos = workspaceRecord(
        workEvents(prepared.store, located.task.id, ["workspace.prepared"]),
      )?.repos;
    }
  }
  const resolved = resolveOnto(ask);
  if ("refused" in resolved) throw new LookupError(resolved.refused);
  return resolved.onto;
}

/**
 * What a task may not be started with in this factory, refused before the task exists
 * (`LookupError`): an entry stage the blueprint does not have or that is past a delivery's guard,
 * and a request without acceptance criteria in a factory that requires them. A benchmark trial
 * creates its task from a suite and is not a request.
 */
function refuseStart(
  prepared: FactoryRuntime,
  { entryStage, purpose }: StartOptions,
  criteria: TaskDescription["criteria"],
): void {
  if (entryStage !== undefined)
    refuseEntry(prepared, entryStage, stagesOf(prepared.effective));
  const refusal =
    purpose !== undefined
      ? undefined
      : criteriaRefusal(prepared.effective, criteria);
  if (refusal !== undefined) throw new LookupError(refusal);
}

/** A factory that delivers needs `gh` before its task exists (774). */
function refuseWithoutTools(runtime: Runtime, prepared: FactoryRuntime): void {
  const noTool = deliveryToolRefusal(prepared.effective, {
    parent: runtime.env,
    pass: runtime.config().commands.env.pass,
  });
  if (noTool !== undefined) throw new LookupError(noTool);
}

/** The harness this machine chose and why, recorded once so a run on an agent nobody named can be explained. */
function chosenHarness(runtime: Runtime) {
  const { type, source, by } = runtime.config().harness;
  return by === undefined ? { type, source } : { type, source, by };
}

async function startOn(
  runtime: Runtime,
  prepared: FactoryRuntime,
  options: StartOptions,
  described: TaskDescription,
): Promise<StartResult> {
  const { entry } = prepared;
  const { criteria, request } = described;
  const { entryStage, purpose, onto, documents } = options;
  refuseStart(prepared, options, criteria);
  refuseWithoutTools(runtime, prepared);
  const parent =
    onto === undefined ? undefined : ontoFor(runtime, prepared, options, onto);
  const resolved = {
    ...described,
    harness: chosenHarness(runtime),
    entryStage: entryStageOf(prepared, { entryStage, purpose, criteria }),
    onto: parent,
    ...(parent === undefined
      ? await targetFor(runtime, prepared, options)
      : { targetBranch: targetOfParent(prepared, parent.task) }),
  };
  const cause = causeOf(runtime, entry, options);
  const task = prepared.store.transaction(() => {
    const created = prepared.executor.createTask(request, {
      ...resolved,
      causedBy: cause?.record,
      documents,
    });
    options.onCreated?.(created.id);
    cause?.tell(created.id);
    return created;
  });
  const summary = taskSummary(entry, task, prepared.store);
  const earlier = earlierWith(prepared.store, options.ticket);
  if (earlier !== undefined) options.onEarlier?.(earlier.text);
  const before = earlier === undefined ? {} : { earlier };
  if (options.detach) return { task: summary, ...before };
  const out = await runTask(runtime, prepared, task.id, options);
  await tidyResults(runtime, entry, prepared.store, prepared.effective);
  return {
    ...before,
    task: taskSummary(
      entry,
      prepared.store.getTask(task.id) ?? task,
      prepared.store,
    ),
    outcome: runSummary(runtime, out),
  };
}

/**
 * Continues a task in this process: a queued task, one whose gate was answered, or one left
 * running by a process that died. A task waiting at an open gate stays there. Only events after
 * the call starts are reported.
 */
export async function continueTask(
  runtime: Runtime,
  named: string,
  hooks: RunHooks = {},
): Promise<RunSummary> {
  const { entry, store, task } = locateTask(runtime, named);
  const use = await runtime.useFor(entry, task.id);
  try {
    const out = await runTask(
      runtime,
      use.build,
      task.id,
      hooks,
      lastSeq(store, task.id),
    );
    await tidyResults(runtime, entry, store, use.build.effective);
    return runSummary(runtime, out);
  } finally {
    await use.done();
  }
}

/** True when an `ofs start` process is alive on this `$OFS_HOME`. */
export function runtimeProcessAlive(runtime: Runtime): boolean {
  return runtime.machine.runtimeProcess()?.alive ?? false;
}
