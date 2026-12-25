/**
 * What a task did with the target of an answer: `GET /api/task/<id>/checkpoints`
 * (docs/execution.md, "Running to a checkpoint"). The log has no event for a checkpoint or for a
 * gate approved ahead: how far the task runs is folded by `standingRunTo`, as the executor does it,
 * a gate was approved ahead when its `gate.answered` names the approval that gave the answer, and a
 * checkpoint was passed when the task left its stage on the way to a target.
 */
import { addTurnCost, emptyCost } from "../../../numbers/index.js";
import { ConfigError } from "../../../exec/config.js";
import type { EventOf, OfsEvent } from "../../../exec/events.js";
import { factoryCopy } from "../../../exec/factory-copy.js";
import { factoryState } from "../../../exec/factory-digest.js";
import { BlueprintIndex } from "../../../exec/graph.js";
import {
  NEXT_STAGE,
  PULL_REQUEST,
  RUN_TO_GATE,
  type StandingRunTo,
  standingRunTo,
  taskRunTo,
} from "../../../exec/run-to.js";
import { answerWays } from "../../../exec/run-to-plan.js";
import {
  type Checkpoint,
  checkpointsOf,
  preApprovable,
} from "../../../exec/run-to-stop.js";
import type { Store } from "../../../exec/store.js";
import type { ExpandedBlueprint } from "../../../model/types.js";
import { fieldsOf, textOf } from "../../../numbers/payload.js";
import type { Route } from "../routes.js";
import type {
  CheckpointAheadView,
  CheckpointReachedView,
  CheckpointStopView,
  PreApprovedGateView,
  TaskCheckpointsResponse,
} from "./checkpoint-types.js";
import { findTask } from "./task.js";

/** The events that say which files of its factory a task runs under, as `factoryState` reads them. */
export const DIGEST_EVENTS = [
  "task.created",
  "factory.digest_recorded",
  "factory.accepted",
] as const;

/**
 * What `standingRunTo` reads, the events with which a task leaves a stage behind, and those that
 * say under which files it did.
 */
const WAY_EVENTS = [
  ...DIGEST_EVENTS,
  "stage.started",
  "stage.ended",
  "gate.opened",
  "gate.answered",
  "gate.reopened",
  "task.completed",
] as const;

/** What the task did since an answer: its commits, its checks and its turns. */
const WORK_EVENTS = [
  "workspace.committed",
  "check.ran",
  "turn.completed",
] as const;

type Answered = EventOf<"gate.answered">;

/** The gates an approval answered, without one the runtime opened again. */
function preApprovedOf(events: readonly OfsEvent[]): PreApprovedGateView[] {
  const given = new Map<string, Answered>();
  const found = new Map<string, PreApprovedGateView>();
  for (const event of events) {
    if (event.type === "gate.reopened") {
      given.delete(event.payload.gateId);
      found.delete(event.payload.gateId);
    }
    if (event.type !== "gate.answered") continue;
    const { gateId, gate, approval } = event.payload;
    given.set(gateId, event);
    if (approval === undefined) continue;
    const view: PreApprovedGateView = {
      gateId,
      gate,
      byGate: approval.gate,
      byGateId: approval.gateId,
      to: approval.to,
      at: event.time,
    };
    if (event.stage !== undefined) view.stage = event.stage;
    const answer = given.get(approval.gateId)?.id;
    if (answer !== undefined) view.answerEvent = answer;
    found.set(gateId, view);
  }
  return [...found.values()];
}

/** The digest of the files the task runs under from this event on; undefined when it gives none. */
export function digestGiven(event: {
  type: string;
  payload?: unknown;
}): string | undefined {
  if (!DIGEST_EVENTS.some((type) => type === event.type)) return undefined;
  const payload = fieldsOf(event.payload);
  return textOf(
    payload[event.type === "task.created" ? "factoryDigest" : "digest"],
  );
}

type CheckpointsUnder = (digest: string | undefined) => readonly Checkpoint[];

/**
 * The checkpoints of the factory as a digest names it, from the runtime's copy, each copy read once.
 * None where there is no copy, or none this version can read: then nobody can say that a task was
 * at one.
 */
export function checkpointsUnder(store: Store): CheckpointsUnder {
  const known = new Map<string, readonly Checkpoint[]>();
  const read = (digest: string): readonly Checkpoint[] => {
    try {
      const blueprint = factoryCopy(store, digest)?.blueprint;
      return blueprint === undefined ? [] : checkpointsOf({ blueprint });
    } catch (error) {
      if (error instanceof ConfigError) return [];
      throw error;
    }
  };
  return (digest) => {
    if (digest === undefined) return [];
    const found = known.get(digest) ?? read(digest);
    known.set(digest, found);
    return found;
  };
}

/**
 * The checkpoint a task stands at where it stopped after `stage`: the one the runtime names, or,
 * where the target was the next stage or the pull request, the first the factory has there.
 */
export function checkpointAt(
  at: string,
  stage: string | undefined,
  checkpoints: readonly Checkpoint[],
): string | undefined {
  if (at !== NEXT_STAGE && at !== PULL_REQUEST) return at;
  return checkpoints.find((one) => one.stage === stage)?.name;
}

/** The checkpoints of the stages a task leaves behind while `standing` says how far it runs. */
function leftBehind(
  standing: StandingRunTo,
  stages: ReadonlySet<string>,
  checkpoints: readonly Checkpoint[],
  /** The checkpoint the task stops at with this step; none when it goes on. */
  stop: { at: string | undefined; time: string } | undefined,
  time: string,
): CheckpointReachedView[] {
  const come = checkpoints.filter(
    ({ stage }) => stages.has(stage) && standing.ended.includes(stage),
  );
  const last = come.findIndex(({ name }) => name === stop?.at);
  // One that is listed after the one the task stopped at is not come to before the task goes on.
  return (last === -1 ? come : come.slice(0, last + 1)).map(
    ({ name, stage }) => {
      const stopped = name === stop?.at;
      return {
        checkpoint: name,
        stage,
        stopped,
        to: standing.to,
        sinceGate: standing.approval.gate,
        at: stopped && stop !== undefined ? stop.time : time,
      };
    },
  );
}

/**
 * Each checkpoint the task came to under a target, in log order. Whether it went past one is known
 * when it leaves the stage: until then a gate of the stage can still ask, and give another target.
 * The checkpoints are those of the files it ran under then: a person can accept others later.
 */
function reachedOf(
  events: readonly OfsEvent[],
  under: CheckpointsUnder,
): CheckpointReachedView[] {
  let checkpoints: readonly Checkpoint[] = [];
  const out: CheckpointReachedView[] = [];
  let ended = new Set<string>();
  let time = "";
  for (const [at, event] of events.entries()) {
    const digest = digestGiven(event);
    if (digest !== undefined) checkpoints = under(digest);
    if (event.type === "stage.ended" || event.type === "gate.answered")
      time = event.time;
    if (event.type === "stage.ended") {
      if (event.stage !== undefined) ended.add(event.stage);
      continue;
    }
    const reached =
      event.type === "gate.opened" ? event.payload.reached : undefined;
    const leaves =
      event.type === "stage.started" ||
      event.type === "task.completed" ||
      reached !== undefined;
    if (!leaves) continue;
    const standing = checkpoints.some(({ stage }) => ended.has(stage))
      ? standingRunTo(events.slice(0, at))
      : undefined;
    if (standing !== undefined && standing.stopped === undefined)
      out.push(
        ...leftBehind(
          standing,
          ended,
          checkpoints,
          reached && {
            at: checkpointAt(reached.at, event.stage, checkpoints),
            time: event.time,
          },
          time,
        ),
      );
    ended = new Set();
  }
  return out;
}

/** The files, the checks and the cost of what the task did after the event `since`. */
function workSince(
  store: Store,
  taskId: string,
  since: string,
): Pick<CheckpointStopView, "filesChanged" | "checks" | "cost"> {
  const events = store.eventsOf(taskId, ["gate.answered", ...WORK_EVENTS]);
  const files = new Set<string>();
  const checks = new Map<string, boolean>();
  const cost = emptyCost();
  const from = events.findIndex(({ id }) => id === since);
  for (const event of events.slice(from + 1)) {
    if (event.type === "workspace.committed")
      for (const path of event.payload.paths)
        files.add(`${event.payload.repository}\n${path}`);
    if (event.type === "check.ran")
      checks.set(
        `${event.stage ?? ""}\n${event.payload.name}`,
        event.payload.passed,
      );
    if (event.type === "turn.completed") addTurnCost(cost, event.payload.usage);
  }
  return {
    filesChanged: files.size,
    checks: {
      passed: [...checks.values()].filter(Boolean).length,
      total: checks.size,
    },
    cost,
  };
}

/** What `continue` can do at the gate where the task stopped; nothing where that cannot be read. */
function waysOn(store: Store, gateId: string) {
  const gate = store.getGate(gateId);
  if (gate === undefined) return undefined;
  const read = answerWays(store, gate);
  return "problem" in read
    ? undefined
    : read.ways.find(({ choice }) => choice === "continue");
}

/**
 * What is ahead, without the stages that ran since the answer and what belongs to them: the way
 * back to one is only a rework, and a list of what is still to come does not promise one.
 */
function aheadOf(
  ways: ReturnType<typeof waysOn>,
  ran: ReadonlySet<string>,
  graph: BlueprintIndex,
): CheckpointAheadView[] {
  const out: CheckpointAheadView[] = [];
  let stage = "";
  for (const { name, kind } of ways?.without?.steps ?? []) {
    if (kind === "stage") stage = name;
    if (ran.has(stage)) continue;
    const view: CheckpointAheadView = { name, kind };
    if (kind === "gate" && graph.hasStage(stage)) {
      const of = graph.stage(stage);
      const gate = of.gates.find((one) => one.name === name);
      if (gate !== undefined && preApprovable(of, gate) !== undefined)
        view.preApprovable = true;
    }
    out.push(view);
  }
  return out;
}

/** The stop the task waits at, when that is a checkpoint and not the end of any other stretch. */
function stopOf(
  store: Store,
  taskId: string,
  events: readonly OfsEvent[],
  under: CheckpointsUnder,
  blueprint: ExpandedBlueprint,
): CheckpointStopView | undefined {
  const open = store
    .listGates({ taskId, status: "open" })
    .find(({ gate }) => gate === RUN_TO_GATE);
  const opened = events.find(
    (event) =>
      event.type === "gate.opened" && event.payload.gateId === open?.id,
  );
  if (opened?.type !== "gate.opened") return undefined;
  const { gateId, reached } = opened.payload;
  if (reached === undefined || opened.stage === undefined) return undefined;
  const digest = events
    .slice(0, events.indexOf(opened))
    .map(digestGiven)
    .findLast((one) => one !== undefined);
  const checkpoint = checkpointAt(reached.at, opened.stage, under(digest));
  if (checkpoint === undefined) return undefined;
  const answer = events.findLastIndex(
    (event) =>
      event.type === "gate.answered" &&
      event.payload.gateId === reached.approvalGateId,
  );
  const said = events[answer];
  if (said?.type !== "gate.answered") return undefined;
  const graph = new BlueprintIndex(blueprint);
  const ended = new Set(
    events
      .slice(answer)
      .flatMap((event) =>
        event.type === "stage.ended" ? (event.stage ?? []) : [],
      ),
  );
  const ways = waysOn(store, gateId);
  return {
    gateId,
    checkpoint,
    stage: opened.stage,
    sinceGate: said.payload.gate,
    stoppedAt: opened.time,
    // A scope ends with its last stage, which is what ran.
    stagesRun: [...ended].filter(
      (name) => !graph.hasStage(name) || graph.stage(name).kind === "leaf",
    ),
    ...workSince(store, taskId, said.id),
    targets: (ways?.targets ?? [])
      .filter(({ refused }) => refused === undefined)
      .map(({ to }) => to),
    ahead: aheadOf(ways, ended, graph),
  };
}

/** The blueprint the task runs under, from the runtime's copy of it, with its checkpoints. */
function declared(store: Store, taskId: string) {
  const { digest } = factoryState(store, taskId);
  const blueprint =
    digest === undefined ? undefined : factoryCopy(store, digest)?.blueprint;
  return blueprint === undefined
    ? undefined
    : { blueprint, checkpoints: checkpointsOf({ blueprint }) };
}

function checkpointsIn(store: Store, taskId: string): TaskCheckpointsResponse {
  const events = store.eventsOf(taskId, WAY_EVENTS);
  const response: TaskCheckpointsResponse = {
    checkpoints: [],
    preApproved: preApprovedOf(events),
    reached: [],
  };
  const runTo = taskRunTo(store, taskId);
  if (runTo !== undefined)
    response.runTo = { to: runTo.to, gate: runTo.approval.gate };
  try {
    const factory = declared(store, taskId);
    if (factory === undefined) return response;
    const { blueprint, checkpoints } = factory;
    const under = checkpointsUnder(store);
    const reached = reachedOf(events, under);
    const stop = stopOf(store, taskId, events, under, blueprint);
    return {
      ...response,
      checkpoints,
      reached,
      ...(stop !== undefined && { stop }),
    };
  } catch (error) {
    // A copy this version cannot read has no checkpoint to show; its log still has the gates.
    if (error instanceof ConfigError) return response;
    throw error;
  }
}

export const routes: Route[] = [
  {
    pattern: /^\/api\/task\/(?<task>[^/]+)\/checkpoints$/,
    handle: ({ ctx, params }): TaskCheckpointsResponse => {
      const { store, task } = findTask(ctx, params["task"] ?? "");
      return checkpointsIn(store, task.id);
    },
  },
];
