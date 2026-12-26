/**
 * What opening an ended task again would do, and why it is refused (`ofs reopen`,
 * docs/execution.md, "Rounds"). `reopen.ts` holds the command to it and the control room's server
 * asks it, so the page and the command cannot disagree. Nothing here writes.
 */
import {
  DELIVER_LOG_TYPES,
  taskDelivery,
  taskOnto,
  taskTarget,
} from "../deliver/state.js";
import { isObject } from "../load/json.js";
import type { Edge, Stage } from "../model/types.js";
import { otherRunningFix } from "./complaint-fixes.js";
import { UnknownTaskError } from "./errors.js";
import type { OfsEvent } from "./events.js";
import type { BlueprintIndex } from "./graph.js";
import { landedOf } from "./landed.js";
import { leaseHeld } from "./lease.js";
import { lastReopened, workEvents } from "./rounds.js";
import type { Store, TaskRecord } from "./store.js";
import { taskBranchName, taskCreatedBranch } from "./task-branch.js";

/** What opens a task again. */
export interface Reopening {
  /** Why, in the words of whoever opens it. */
  reason: string;
  /** The check that failed and is the reason. */
  check?: { name: string; url?: string };
  /** The stage to begin at; without it, the one of the worker who made the change. */
  from?: string;
  /** In place of `from`: the stage this worker had last. */
  worker?: string;
}

/** What a new round would begin at and do again. */
export interface ReopenPlan {
  round: number;
  from: string;
  /** The stages that run again, in the order of the blueprint. */
  again: string[];
  /** Those of them that lead to `from`: what they gave stands until they run again. */
  stands?: string[];
  /** The new branch, for a change that landed, and the branch it landed on when the log names it. */
  branch?: string;
  target?: string;
}

/**
 * Adds the stage and all that can follow it without going back. A stage whose only ways on lead
 * back, as the last one of a loop beside the main way, is followed there: it goes nowhere else.
 */
function markFrom(
  stages: Readonly<Record<string, Stage>>,
  name: string,
  back: ReadonlySet<Edge>,
  into: Set<string>,
): void {
  const stage = stages[name];
  if (stage === undefined || into.has(name)) return;
  into.add(name);
  const on = stage.to.filter((edge) => !back.has(edge));
  for (const { to } of on.length > 0 ? on : stage.to)
    markFrom(stages, to, back, into);
}

/** The edges that lead back: to a stage the way from the scope's start is still in. */
function backEdges(
  stages: Readonly<Record<string, Stage>>,
  start: readonly Edge[],
): Set<Edge> {
  const back = new Set<Edge>();
  const way = new Set<string>();
  const done = new Set<string>();
  const follow = (edges: readonly Edge[]): void => {
    for (const edge of edges) {
      const stage = stages[edge.to];
      if (stage === undefined) continue;
      if (way.has(edge.to)) back.add(edge);
      else if (!done.has(edge.to)) {
        way.add(edge.to);
        follow(stage.to);
        way.delete(edge.to);
        done.add(edge.to);
      }
    }
  };
  follow(start);
  return back;
}

/** The stages from which the way on, never back, comes to `to`. */
function leadingTo(
  stages: Readonly<Record<string, Stage>>,
  to: string,
  back: ReadonlySet<Edge>,
): Set<string> {
  const leading = new Set<string>();
  for (let size = -1; size !== leading.size; ) {
    size = leading.size;
    for (const [name, stage] of Object.entries(stages))
      if (
        stage.to.some(
          (edge) => !back.has(edge) && (edge.to === to || leading.has(edge.to)),
        )
      )
        leading.add(name);
  }
  return leading;
}

/**
 * The stages that run again when a task begins at `from`: that one and every one that can follow it
 * without going back, those nested in them included. For a stage that may go on or back, as a review
 * does, what only its way back leads to is not among them.
 *
 * `stands` are those that come before `from` all the same, since only a way back leads to them: the
 * plan of a fix, when the task begins at the fix. `from` works with what they gave.
 */
export function stagesFrom(
  graph: BlueprintIndex,
  from: string,
): Pick<ReopenPlan, "again" | "stands"> {
  const again = new Set<string>();
  const before = new Set<string>();
  let scope = graph.root;
  for (const name of graph.pathTo(from)) {
    const stage = graph.stage(name);
    const back = backEdges(scope.stages, scope.start);
    markFrom(scope.stages, name, back, again);
    for (const other of leadingTo(scope.stages, name, back)) before.add(other);
    if (stage.kind === "scope") scope = stage.scope;
  }
  // The stages before `from` in the stages that hold it keep what they gave; those of any other
  // stage that runs again do not.
  const holders = graph.pathTo(from).slice(0, -1);
  const runs = graph
    .allStages()
    .map(({ name }) => name)
    .filter((name) =>
      graph
        .pathTo(name)
        .some(
          (step) =>
            again.has(step) && (step === name || !holders.includes(step)),
        ),
    );
  const stands = runs.filter((name) =>
    graph.pathTo(name).some((step) => before.has(step)),
  );
  return { again: runs, ...(stands.length > 0 && { stands }) };
}

/** Whether the stage is a review (`x-ofs.review`): its worker judges a change and makes none. */
function isReview(stage: Stage): boolean {
  const x = stage.ext["x-ofs"];
  return isObject(x) && x["review"] !== undefined;
}

/** The agent stages of the log that the blueprint has, in the order they began. */
function agentVisits(
  events: readonly OfsEvent[],
  graph: BlueprintIndex,
): { stage: string; worker: string | undefined }[] {
  return events.flatMap((e) =>
    e.type === "stage.started" &&
    e.payload.session !== undefined &&
    e.stage !== undefined &&
    graph.hasStage(e.stage)
      ? [{ stage: e.stage, worker: e.worker }]
      : [],
  );
}

/** The stage a round begins at when none is named, or why there is none. */
function stageToBegin(
  store: Store,
  taskId: string,
  graph: BlueprintIndex,
  worker: string | undefined,
): { stage: string } | { refused: string } {
  const visits = agentVisits(store.eventsOf(taskId, ["stage.started"]), graph);
  if (worker !== undefined)
    return (
      visits.findLast((visit) => visit.worker === worker) ?? {
        refused: `${worker} has had no stage of task ${taskId} yet; name the stage to begin at`,
      }
    );
  const made = visits.filter(({ stage }) => !isReview(graph.stage(stage)));
  const committed = store
    .eventsOf(taskId, ["workspace.committed"])
    .flatMap(({ stage }) => made.find((visit) => visit.stage === stage) ?? []);
  return (
    committed.at(-1) ??
    made.at(-1) ?? {
      refused: `no worker of task ${taskId} has made a change yet; name the stage to begin at with --from <stage>`,
    }
  );
}

/** Why a task is not opened again. */
export interface NotReopened {
  refused: string;
  /** It ends by itself, and no event of the task tells when. */
  forNow?: true;
}

/** Why the task cannot be opened again as it is now; undefined when it can. */
function notNow(store: Store, task: TaskRecord): NotReopened | undefined {
  const { id, status } = task;
  if (status === "cancelled")
    return {
      refused: `task ${id} was cancelled, and goes on where it stood with: ofs retry ${id}`,
    };
  if (status !== "completed" && status !== "failed")
    return {
      refused: `task ${id} is ${status}: only a completed or a failed task is opened again`,
    };
  if (leaseHeld(store, id))
    return {
      refused: `task ${id} is ${status} and something still works on it: the steps of its end run, or its workspace is being removed; try again when that is done`,
      forNow: true,
    };
  const fix = otherRunningFix(store, id);
  return fix === undefined
    ? undefined
    : {
        refused: `task ${id} fixes the complaints ${fix.group}, and another fix of them is running (${fix.taskId}); open it again when that one has ended`,
        forNow: true,
      };
}

/** The branch the change landed on: the task's own target, else what its pull request was against. */
function landedOn(events: readonly OfsEvent[]): string | undefined {
  const base = taskDelivery(events)?.base;
  return (
    taskTarget(events) ?? (base === taskOnto(events)?.branch ? undefined : base)
  );
}

/**
 * The pull request of the round while the log knows of no landing: only the forge can say whether
 * it is merged, and with that whether the next round begins on a new branch.
 */
export function undecidedPull(
  store: Store,
  task: TaskRecord,
): { url: string } | undefined {
  return landedOf(store, task) === undefined
    ? taskDelivery(workEvents(store, task.id, DELIVER_LOG_TYPES))
    : undefined;
}

/**
 * The branch of the round: a new one when the change landed, since the old one is spent. None
 * while the task goes on with the branch it has.
 */
function newBranch(
  store: Store,
  task: TaskRecord,
  round: number,
): Pick<ReopenPlan, "branch" | "target"> {
  if (landedOf(store, task) === undefined) return {};
  const target = landedOn(workEvents(store, task.id, DELIVER_LOG_TYPES));
  const first =
    taskCreatedBranch(store.eventsOf(task.id, ["task.created"])) ??
    taskBranchName(task.id);
  const branch = `${first}-r${round}`;
  return target === undefined ? { branch } : { branch, target };
}

/** What opening the task again would do, or why it is refused. Writes nothing. */
export function planReopen(
  store: Store,
  graph: BlueprintIndex,
  taskId: string,
  { from: named, worker }: Pick<Reopening, "from" | "worker"> = {},
): ReopenPlan | NotReopened {
  const task = store.getTask(taskId);
  if (!task) throw new UnknownTaskError(taskId);
  const refused = notNow(store, task);
  if (refused !== undefined) return refused;
  const begin =
    named === undefined
      ? stageToBegin(store, taskId, graph, worker)
      : { stage: named };
  if ("refused" in begin) return begin;
  const { stage: from } = begin;
  if (!graph.hasStage(from))
    return {
      refused: `the blueprint of task ${taskId} has no stage ${JSON.stringify(from)}; its stages: ${graph
        .allStages()
        .map(({ name }) => name)
        .join(", ")}`,
    };
  const round = (lastReopened(store, taskId)?.payload.round ?? 1) + 1;
  return {
    round,
    from,
    ...stagesFrom(graph, from),
    ...newBranch(store, task, round),
  };
}
