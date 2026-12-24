/**
 * The way a task has before it from an open gate, under an answer and a target (`ofs answer
 * --to`, docs/execution.md, "Running to a checkpoint"): the stages it can come to before it
 * stops, the gates there and what becomes of each, the checkpoints, and what lies after the stop.
 * Read from the blueprint the task runs under and from nothing else: it says what the factory's
 * file allows, not what the task will choose. Where more than one way leads on, every one is
 * followed and `branches` says so. Only a reader of a gate needs it (the control room's answer
 * form); the executor does not.
 */
import type { Stage } from "../model/types.js";
import { decidedTarget } from "./edge-output.js";
import { edgeCondition } from "./edge-when.js";
import { factoryCopy } from "./factory-copy.js";
import { factoryState } from "./factory-digest.js";
import { BlueprintIndex } from "./graph.js";
import {
  ITERATE,
  NEXT_STAGE,
  PULL_REQUEST,
  RUN_TO_EVENTS,
  RUN_TO_GATE,
  standingRunTo,
  targetRefusal,
} from "./run-to.js";
import { behindRefusal, nextFrom } from "./run-to-ahead.js";
import {
  type Checkpoint,
  checkpointsOf,
  delivers,
  preApprovable,
} from "./run-to-stop.js";
import type { GateRecord, Store } from "./store.js";

/** One thing on a way, in the order the task can come to it. */
export interface WayStep {
  name: string;
  kind: "stage" | "gate" | "checkpoint";
  /**
   * `runs`: a stage the task can come to before it stops. `preapproved`: a gate the approval
   * answers. `passes`: a checkpoint the task goes past. `stops`: where the task stops (a gate that
   * waits for an answer, the checkpoint that is reached, or the stage after which the task stops
   * when the target names no checkpoint). `later`: after that stop.
   */
  does: "runs" | "preapproved" | "passes" | "stops" | "later";
}

/** A way, and whether it is one: `branches` when a stage on it has more than one way on. */
export interface Way {
  steps: WayStep[];
  branches: boolean;
}

/** A target an answer may name, with its way, or with why this answer cannot name it. */
export interface TargetWay extends Partial<Way> {
  to: string;
  refused?: string;
}

/** What one answer at the gate can do. */
export interface AnswerWays {
  /** The answer; absent for a gate that takes any words. */
  choice?: string;
  /** Set when the answer does not send the task on: it ends it. Then nothing else is set. */
  ends?: true;
  /** What the answer does without a target; `standing` when a target given earlier stays. */
  without?: Way & { standing?: string };
  targets: TargetWay[];
}

/** Where a way begins: the gate's stage, and where the task can go from it. */
interface Start {
  graph: BlueprintIndex;
  checkpoints: readonly Checkpoint[];
  from: Stage;
  /** The stage asked in the middle of its work: it has still to end. */
  working: boolean;
  /** The gates of `from` that are asked after this one, before its edges. */
  left: readonly string[];
  next: readonly string[];
  /** The stages the task has been in: after the stop, one of them is only come back to. */
  been: ReadonlySet<string>;
}

/** What a walk found: the stages, and whether the way forked. */
interface Walked {
  seen: Set<string>;
  stopped: Set<string>;
  branches: boolean;
}

/**
 * Where the task can go after a stage on the way. Every edge, unless an approval answers every
 * gate of the stage and its edges read nothing but those gates: then the answers decide, as they
 * will when the task is there.
 */
function onward(stage: Stage, approved: boolean): string[] {
  const all = stage.to.map((edge) => edge.to);
  if (!approved || stage.gates.length === 0) return all;
  const given = new Map<string, string>();
  for (const gate of stage.gates) {
    const answer = preApprovable(stage, gate);
    if (answer === undefined) return all;
    given.set(gate.name, answer);
  }
  const onlyThese = stage.to.every((edge) => {
    const reads = edgeCondition(edge);
    return (
      reads === undefined ||
      ((reads.of ?? stage.name) === stage.name && reads.gate !== undefined)
    );
  });
  if (!onlyThese) return all;
  const decided = decidedTarget(stage, {
    outputs: {},
    gates: new Map([[stage.name, given]]),
    sameWork: () => undefined,
  });
  return decided === undefined ? all : [decided];
}

/** Follows every way from `first`, each up to the first stage `stops` says the task stops in. */
function walk(
  graph: BlueprintIndex,
  first: { stage: string; to: readonly string[] }[],
  stops: (stage: Stage) => boolean,
  approved = false,
): Walked {
  const found: Walked = {
    seen: new Set(),
    stopped: new Set(),
    branches: false,
  };
  const left = new Set<string>();
  const follow = (stage: string, to: readonly string[]): void => {
    if (new Set(to).size > 1) found.branches = true;
    for (const target of to) {
      if (target !== "end") enter(target);
      else {
        // The end of a nested scope ends the stage that holds it.
        const holder = graph.pathTo(stage).at(-2);
        if (holder !== undefined) end(holder);
      }
    }
  };
  const end = (name: string): void => {
    if (left.has(name)) return;
    left.add(name);
    found.seen.add(name);
    const stage = graph.stage(name);
    if (stops(stage)) found.stopped.add(name);
    else follow(name, onward(stage, approved));
  };
  const enter = (name: string): void => {
    if (found.seen.has(name)) return;
    const stage = graph.stage(name);
    if (stage.kind === "leaf") return end(name);
    found.seen.add(name);
    follow(
      name,
      stage.scope.start.map((edge) => edge.to),
    );
  };
  for (const { stage, to } of first) follow(stage, to);
  return found;
}

/** The stages at whose end the task stops for `to`; none without a target. */
function goalsOf(start: Start, to: string | undefined): ReadonlySet<string> {
  const stages = start.graph.allStages();
  if (to === undefined) return new Set();
  if (to === NEXT_STAGE)
    return new Set(stages.filter((s) => s.kind === "leaf").map((s) => s.name));
  if (to === PULL_REQUEST)
    return new Set(stages.filter(delivers).map((s) => s.name));
  const at = start.checkpoints.findIndex((c) => c.name === to);
  return new Set(start.checkpoints.slice(Math.max(0, at)).map((c) => c.stage));
}

/** The gates of a stage as steps, and whether one of them waits for an answer. */
interface GateSteps {
  steps: WayStep[];
  waits: boolean;
}

/** The gates `names` of a stage, with what an approval makes of each: the first that waits stops the task. */
function gateSteps(
  stage: Stage,
  names: readonly string[],
  approved: boolean,
): GateSteps {
  const steps: WayStep[] = [];
  let waits = false;
  for (const gate of stage.gates.filter((g) => names.includes(g.name))) {
    const ahead = approved && preApprovable(stage, gate) !== undefined;
    const does = waits ? "later" : ahead ? "preapproved" : "stops";
    steps.push({ name: gate.name, kind: "gate", does });
    if (!ahead) waits = true;
  }
  return { steps, waits };
}

/** The checkpoints of a stage the task reaches, and the stop where the target names none. */
function reachedSteps(
  start: Start,
  stage: Stage,
  to: string | undefined,
  goal: boolean,
): WayStep[] {
  const target = start.checkpoints.findIndex((c) => c.name === to);
  let stopped = false;
  const steps = start.checkpoints.flatMap((checkpoint, at): WayStep[] => {
    if (checkpoint.stage !== stage.name) return [];
    const here = goal && target !== -1 && at >= target && !stopped;
    if (here) stopped = true;
    const does = here ? "stops" : stopped ? "later" : "passes";
    return [{ name: checkpoint.name, kind: "checkpoint", does }];
  });
  return goal && to === PULL_REQUEST
    ? [...steps, { name: PULL_REQUEST, kind: "checkpoint", does: "stops" }]
    : steps;
}

/** Every step of a stage after the stop. */
const laterSteps = (start: Start, stage: Stage): WayStep[] => [
  { name: stage.name, kind: "stage", does: "later" },
  ...stage.gates.map(
    (gate): WayStep => ({ name: gate.name, kind: "gate", does: "later" }),
  ),
  ...start.checkpoints
    .filter((checkpoint) => checkpoint.stage === stage.name)
    .map((c): WayStep => ({ name: c.name, kind: "checkpoint", does: "later" })),
];

/** The steps of a stage the task comes to before it stops. */
function stageSteps(
  start: Start,
  stage: Stage,
  to: string | undefined,
  goal: boolean,
): WayStep[] {
  const all = stage.gates.map((gate) => gate.name);
  const gates = gateSteps(stage, all, to !== undefined);
  // After the next stage the task stops with no checkpoint to name: the stage itself says so.
  const last = goal && to === NEXT_STAGE && !gates.waits;
  const own: WayStep = {
    name: stage.name,
    kind: "stage",
    does: last ? "stops" : "runs",
  };
  if (gates.waits)
    return [
      own,
      ...gates.steps,
      ...laterSteps(start, stage).filter((step) => step.kind === "checkpoint"),
    ];
  return [own, ...gates.steps, ...reachedSteps(start, stage, to, goal)];
}

/** The steps of the gate's own stage: the gates it still asks, and its end where the task stops there. */
function ownSteps(
  start: Start,
  to: string | undefined,
  /** The task stops at the end of this stage: it is the target, and it ends after the answer. */
  goal: boolean,
  asked: GateSteps,
): WayStep[] {
  const { from, working } = start;
  const last = goal && to === NEXT_STAGE && !asked.waits;
  const own: WayStep[] =
    working || last
      ? [{ name: from.name, kind: "stage", does: last ? "stops" : "runs" }]
      : [];
  return asked.waits || !(working || goal)
    ? [...own, ...asked.steps]
    : [...own, ...asked.steps, ...reachedSteps(start, from, to, goal)];
}

/**
 * The way from the gate with a target, or with none, in the order the task can come to each
 * stage. `kept`: the target was given at an earlier gate, so the end of this gate's own stage
 * counts; one given with this answer starts from here, and this stage is behind it.
 */
function wayTo(start: Start, to: string | undefined, kept = false): Way {
  const { graph, from, working } = start;
  const goals = goalsOf(start, to);
  const waits = (stage: Stage) =>
    stage.gates.some(
      (gate) => to === undefined || preApprovable(stage, gate) === undefined,
    );
  const stops = (stage: Stage) => goals.has(stage.name) || waits(stage);
  const asked = gateSteps(from, start.left, to !== undefined);
  const goal = (working || kept) && goals.has(from.name);
  // A gate of the stage itself that waits is the stop, and so is the end of the stage where that
  // is the target: nothing runs before either.
  const before: Walked =
    asked.waits || goal
      ? { seen: new Set(), stopped: new Set([from.name]), branches: false }
      : walk(
          graph,
          [{ stage: from.name, to: start.next }],
          stops,
          to !== undefined,
        );
  const after = walk(
    graph,
    [...before.stopped].map((name) => ({
      stage: name,
      to:
        name === from.name
          ? start.next
          : graph.stage(name).to.map((edge) => edge.to),
    })),
    () => false,
  );
  const steps = ownSteps(start, to, goal, asked);
  // A stage at work stands at the head of the way already.
  for (const name of before.seen)
    if (!(working && name === from.name))
      steps.push(...stageSteps(start, graph.stage(name), to, goals.has(name)));
  for (const name of after.seen)
    if (!before.seen.has(name) && !start.been.has(name))
      steps.push(...laterSteps(start, graph.stage(name)));
  return { steps, branches: before.branches || start.next.length > 1 };
}

/** Where the ways of `choice` begin; undefined when that answer ends the task. */
function startOf(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  checkpoints: readonly Checkpoint[],
  choice: string | undefined,
): Start | undefined {
  const next = nextFrom(store, gate, graph, choice);
  if (next === undefined) return undefined;
  const from = graph.stage(gate.stage);
  const working = gate.mode === "requested";
  const at = from.gates.findIndex((g) => g.name === gate.gate);
  const others = from.gates.map((g) => g.name);
  // A stage at work asks its other gates when it ends; one that ended asks those that follow.
  const left = working
    ? others.filter((name) => name !== gate.gate)
    : gate.mode === "completion" && at !== -1
      ? others.slice(at + 1)
      : [];
  const been = new Set(
    store
      .eventsOf(gate.taskId, ["stage.started"])
      .flatMap((e) => e.stage ?? []),
  );
  return { graph, checkpoints, from, working, left, next, been };
}

/**
 * What each answer of an open gate can do, with and without a target. `problem` when the gate
 * takes no target at all, in the words `ofs answer --to` refuses it with.
 */
export function answerWays(
  store: Store,
  gate: GateRecord,
): { ways: AnswerWays[] } | { problem: string } {
  const opened = store
    .eventsOf(gate.taskId, ["gate.opened"])
    .find((event) => event.payload.gateId === gate.id);
  const targets = opened?.payload.targets;
  const { digest } = factoryState(store, gate.taskId);
  const blueprint =
    digest === undefined ? undefined : factoryCopy(store, digest)?.blueprint;
  if (targets === undefined || blueprint === undefined)
    return {
      problem:
        targets === undefined
          ? "This gate was opened by a version of ofs that recorded no targets: it is answered without one."
          : "The runtime holds no copy of the factory this task runs under, so it cannot tell how far an answer sends the task.",
    };
  const graph = new BlueprintIndex(blueprint);
  const checkpoints = checkpointsOf({ blueprint });
  const standing = standingRunTo(store.eventsOf(gate.taskId, RUN_TO_EVENTS));
  // At the gate where the task stopped, an answer without a target leaves none standing.
  const kept =
    standing === undefined || gate.gate === RUN_TO_GATE
      ? undefined
      : standing.to;
  const choices: (string | undefined)[] =
    gate.answers !== undefined && gate.answers.length > 0
      ? gate.answers
      : [undefined];
  return {
    ways: choices.map((choice): AnswerWays => {
      const named = choice === undefined ? {} : { choice };
      const start = startOf(store, gate, graph, checkpoints, choice);
      if (start === undefined) return { ...named, ends: true, targets: [] };
      // Where the task stopped, `iterate` runs the stage again and stops here again.
      const again = gate.gate === RUN_TO_GATE && choice === ITERATE;
      const without: Way = again
        ? {
            steps: [
              { name: gate.stage, kind: "stage", does: "runs" },
              { name: RUN_TO_GATE, kind: "gate", does: "stops" },
            ],
            branches: false,
          }
        : wayTo(start, kept, true);
      return {
        ...named,
        without: kept === undefined ? without : { ...without, standing: kept },
        targets: targets.map((to): TargetWay => {
          const refused =
            targetRefusal(store, gate, { to, choice, by: "person" }) ??
            behindRefusal(store, gate, { to, choice });
          return refused === undefined
            ? { to, ...wayTo(start, to) }
            : { to, refused };
        }),
      };
    }),
  };
}
