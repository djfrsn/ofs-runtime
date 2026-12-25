/**
 * The runtime API for reading state and starting work: list factories, tasks and open gates,
 * read a task's log (all re-exported from `read.ts`), start (or queue) a task, and continue one.
 * Every function returns plain records.
 *
 * This module never answers a gate, cancels or retries a task: those act for the human and live
 * in `human.ts`, which this module does not import, so an MCP server built on this API cannot
 * reach them.
 */
import { deliveryEntryRefusal, deliveryToolRefusal } from "../deliver/entry.js";
import { resolveOnto, type OntoAsk } from "../deliver/onto.js";
import type { TaskOnto } from "../deliver/stack-types.js";
import { ticketKeyProblem } from "../deliver/tracker.js";
import type { DocumentCandidate } from "../documents/attach.js";
import { criteriaRefusal } from "../exec/criteria.js";
import { effortProblem, type TaskEffort } from "../exec/effort.js";
import { proposingStage } from "../load/xofs-read-only.js";
import {
  startName,
  taskNameProblem,
  type NamedItem,
} from "../exec/task-name.js";
import type { RiskTier, TaskCriterion, TaskTrigger } from "../exec/events.js";
import type { FactorySourceRecord } from "../exec/factory-source-types.js";
import { gateNoteView } from "../exec/gate-note.js";
import { taskWorkspacePath } from "../exec/home.js";
import { waitFields } from "../exec/retry.js";
import { workspaceRecord } from "../exec/workspace-record.js";
import type { TaskHold } from "../exec/hold-types.js";
import {
  loggedWorktrees,
  taskWorktrees,
  type TaskWorktree,
} from "../registry/task-worktrees.js";
import type { EffectiveFactory, Scope } from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";
import type { BranchCommit } from "../registry/factory-source.js";
import { TASK_ID_PATTERN } from "../exec/ids.js";
import {
  LookupError,
  factoryRef,
  gateSummary,
  locateTask,
  noteStaleMinutes,
  storedLabels,
  taskHolds,
  taskNamed,
  taskSummary,
  type FactoryRef,
  type GateSummary,
  type TaskSummary,
} from "./records.js";
import { chooseFactory } from "./choose-factory.js";
import { type CausedBy, causeOf } from "./cause.js";
import { earlierWith, type EarlierTask } from "./earlier.js";
import { lastSeq, runTask, type RunHooks, type TaskOutcome } from "./run.js";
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
  // Asked for only when a gate carries a note: the machine config is read from disk each time.
  const stale = () => noteStaleMinutes(runtime);
  const summary: RunSummary = {
    factory: factoryRef(out.factory),
    taskId: out.taskId,
    status: out.status,
    openGates: out.openGates.map((g) =>
      gateSummary(
        out.factory,
        g,
        now,
        labels,
        gateNoteView(store, g, now, stale),
      ),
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

/** Every stage name of the blueprint, nested scopes included, in declaration order. */
function stageNames(factory: EffectiveFactory): string[] {
  const out: string[] = [];
  const walk = (scope: Scope) => {
    for (const stage of Object.values(scope.stages)) {
      out.push(stage.name);
      if (stage.kind === "scope") walk(stage.scope);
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
  /** Only queue the task (a runner picks it up). */
  detach?: boolean;
  /** A declared risk tier for review stages (docs/review.md). It can raise the tier, never lower it. */
  risk?: RiskTier;
  /**
   * The ticket this task belongs to, as the key of the factory's tracker (`ofs run --ticket`,
   * the `ticket` field of `start_task`). A key that does not fit the pattern is refused before
   * the task exists (docs/delivery.md).
   */
  ticket?: string;
  /** Called once, before the task runs, when a completed task carries the same ticket. */
  onEarlier?: (message: string) => void;
  /**
   * A friendly name for the task (`ofs run --name`, the `name` field of `start_task`), shown where
   * the task is. One that breaks a rule of `src/exec/task-name.ts` is refused before the task exists.
   * Without one the task gets the title of its `item`, or a name derived from the request.
   */
  name?: string;
  /** The poll's item this task is for, as far as it names the task. Never given by a person. */
  item?: NamedItem;
  /**
   * The reasoning level this task asks for, per role (`ofs run --effort`, the `effort` field of
   * `start_task`). It replaces the `reasoningLevel` of that role for this task only; a level
   * whose role or value breaks a rule of `src/exec/effort.ts` is refused before the task exists.
   */
  effort?: TaskEffort;
  /**
   * The acceptance criteria given with the request (`ofs run --criteria`, the `criteria` field
   * of `start_task`), already parsed (`src/exec/criteria.ts`). A factory that requires them
   * (`x-ofs.request.criteria: required`) refuses a task without any before it exists.
   */
  criteria?: readonly TaskCriterion[];
  /**
   * The automation that starts this task (`ofs start`, docs/execution.md), recorded on
   * `task.created`. Never given by a person or an agent.
   */
  trigger?: TaskTrigger;
  /**
   * Called in the transaction that creates the task, with its id: what it writes is kept with the
   * task or not at all, and when it throws there is no task. For the runner's schedules.
   */
  onCreated?: (taskId: string) => void;
  /**
   * The branch of a task for an item the poll claimed (`claimedBranchName`), in place of the
   * usual `ofs/<key>-<task id>`. Never given by a person or an agent.
   */
  branch?: string;
  /**
   * Start this task on top of another task of the same factory (`ofs run --onto`, the `onto`
   * field of `start_task`): its workspace is prepared from that task's branch, and its pull
   * request is opened against it (docs/delivery.md). The parent is named by its task id, or by a
   * ticket key only one task of that factory carries (decision 403).
   */
  onto?: string;
  /** The landed task that caused what this one is to mend (`ofs run --caused-by`, `cause.ts`). */
  causedBy?: CausedBy;
  /**
   * Documents the person attaches to the task (`ofs run --attach`, the MCP tool `start_task`).
   * A batch that breaks a rule of docs/execution.md throws before the task is created.
   */
  documents?: readonly DocumentCandidate[];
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
 * waits at a gate. Refuses (with `FactoryNotRunnableError`) when the factory is not valid or
 * asks for something this machine cannot enforce.
 */
export async function startTask(
  runtime: Runtime,
  options: StartOptions,
): Promise<StartResult> {
  const { entry, at } =
    options.chosen ?? (await chooseForTask(runtime, options.factory));
  // The factory as its files are now, also in a process that built it before (260), read from
  // the source the chosen entry names; the task records it (414). A branch whose
  // declarations chose the factory is not resolved again: the task is on that commit (417).
  const use = await runtime.use(entry, undefined, at);
  try {
    return await startOn(runtime, use.build, options, use.source);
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
        prepared.store.eventsOf(located.task.id, ["workspace.prepared"]),
      )?.repos;
    }
  }
  const resolved = resolveOnto(ask);
  if ("refused" in resolved) throw new LookupError(resolved.refused);
  return resolved.onto;
}

/**
 * What a task may not be started with, each refused before the task exists (`LookupError`): an
 * entry stage the blueprint does not have or that is past a delivery's guard, a ticket key
 * nothing may link to, a name that is not one short line, an effort whose role or level breaks a
 * rule, and a request without acceptance criteria in a factory that requires them.
 */
function refuseStart(prepared: FactoryRuntime, options: StartOptions): void {
  if (options.entryStage !== undefined) {
    const stages = stageNames(prepared.effective);
    if (!stages.includes(options.entryStage)) {
      throw new LookupError(
        `${options.entryStage} is not a stage of ${prepared.entry.name}; stages: ${stages.join(", ")}`,
      );
    }
    // A task cannot be steered past the review or the gate that guards a delivery (decision 296).
    const refused = deliveryEntryRefusal(
      prepared.effective,
      options.entryStage,
    );
    if (refused !== undefined) throw new LookupError(refused);
  }
  // A key is checked before it can reach an address of the tracker, a branch name or a command
  // that names a task, and before the task exists: a task with a key nothing may link to would
  // carry it to every later delivery.
  const keyProblem =
    options.ticket === undefined ? undefined : ticketKeyProblem(options.ticket);
  if (keyProblem !== undefined) {
    throw new LookupError(
      `ticket ${JSON.stringify(options.ticket)} is not a ticket key: ${keyProblem}`,
    );
  }
  const nameProblem =
    options.name === undefined ? undefined : taskNameProblem(options.name);
  if (nameProblem !== undefined) throw new LookupError(`name: ${nameProblem}`);
  // A level is checked here too: one recorded on `task.created` is used by every session of the
  // task, so a role that is not a role name or a level that is not a word would travel with it.
  const effort =
    options.effort === undefined ? undefined : effortProblem(options.effort);
  if (effort !== undefined) throw new LookupError(`effort: ${effort}`);
  // Here, on the one path every request takes (`ofs run`, `start_task`), so each is refused in
  // the same words. A benchmark trial creates its task from a suite and is not a request.
  const criteria = criteriaRefusal(prepared.effective, options.criteria);
  if (criteria !== undefined) throw new LookupError(criteria);
}

/**
 * The stage the task enters at: the one asked for (`--stage`), or, for a request without
 * criteria in a factory that has them proposed (`x-ofs.request.criteria: proposed`), the stage
 * that proposes them. Such a request cannot be steered past that stage: it would run with no
 * criteria and nobody asked for any.
 */
function entryStageOf(
  prepared: FactoryRuntime,
  options: StartOptions,
): string | undefined {
  const { entryStage: asked, criteria = [] } = options;
  const proposing =
    criteria.length > 0 ? undefined : proposingStage(prepared.effective);
  if (proposing !== undefined && asked !== undefined && asked !== proposing)
    throw new LookupError(
      `${prepared.entry.name} has acceptance criteria proposed for a request without them (x-ofs.request.criteria: proposed), and that starts at stage ${proposing}, not at ${asked}: give the criteria with \`ofs run --criteria <file>\` (or start_task's \`criteria\`), or leave the stage out`,
    );
  return proposing ?? asked;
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

type CreateOptions = NonNullable<
  Parameters<FactoryRuntime["executor"]["createTask"]>[1]
>;

/** What a task is created with, from what its start was asked with. */
function createOptionsOf(
  runtime: Runtime,
  prepared: FactoryRuntime,
  options: StartOptions,
  factorySource: FactorySourceRecord,
): CreateOptions {
  const createOptions: CreateOptions = {
    factorySource,
    ...startName(options),
  };
  createOptions.harness = chosenHarness(runtime);
  const entryStage = entryStageOf(prepared, options);
  if (entryStage !== undefined) createOptions.entryStage = entryStage;
  if (options.risk !== undefined) createOptions.risk = options.risk;
  if (options.ticket !== undefined) createOptions.ticket = options.ticket;
  if (options.effort !== undefined && Object.keys(options.effort).length > 0)
    createOptions.effort = options.effort;
  if (options.criteria !== undefined) createOptions.criteria = options.criteria;
  if (options.trigger !== undefined) createOptions.trigger = options.trigger;
  if (options.branch !== undefined) createOptions.branch = options.branch;
  if (options.onto !== undefined)
    createOptions.onto = ontoFor(runtime, prepared, options, options.onto);
  if (options.documents !== undefined)
    createOptions.documents = options.documents;
  if (options.actor !== undefined) createOptions.actor = options.actor;
  return createOptions;
}

async function startOn(
  runtime: Runtime,
  prepared: FactoryRuntime,
  options: StartOptions,
  factorySource: FactorySourceRecord,
): Promise<StartResult> {
  const { entry } = prepared;
  refuseStart(prepared, options);
  refuseWithoutTools(runtime, prepared);
  const createOptions = createOptionsOf(
    runtime,
    prepared,
    options,
    factorySource,
  );
  const cause = causeOf(runtime, entry, options);
  if (cause !== undefined) createOptions.causedBy = cause.record;
  const task = prepared.store.transaction(() => {
    const created = prepared.executor.createTask(
      options.request,
      createOptions,
    );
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
  // The task's own source: a branch task stays on its commit (415).
  const use = await runtime.use(entry, task.id);
  try {
    const out = await runTask(
      runtime,
      use.build,
      task.id,
      hooks,
      lastSeq(store, task.id),
    );
    return runSummary(runtime, out);
  } finally {
    await use.done();
  }
}

/** True when an `ofs start` process is alive on this `$OFS_HOME`. */
export function runtimeProcessAlive(runtime: Runtime): boolean {
  return runtime.machine.runtimeProcess()?.alive ?? false;
}
