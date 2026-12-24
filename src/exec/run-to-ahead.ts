/**
 * Whether the target of an answer (`ofs answer --to`) is still ahead of its gate
 * (docs/execution.md, "Running to a checkpoint"). It is read from the blueprint the task runs under
 * (the runtime's copy of it) and the task's log. Only `gates.ts` needs it: a command that answers
 * no gate does not load it.
 */
import type { Stage } from "../model/types.js";
import {
  declaredCancel,
  declaredRework,
  GATE_CHOICE_EVENTS,
  lastGateChoices,
} from "./edge-gate.js";
import { edgeCondition } from "./edge-when.js";
import { factoryCopy } from "./factory-copy.js";
import { factoryState } from "./factory-digest.js";
import { BlueprintIndex } from "./graph.js";
import { targetOf } from "./rework-criteria.js";
import { NEXT_STAGE, PULL_REQUEST, RUN_TO_GATE, targetText } from "./run-to.js";
import { checkpointsOf, delivers } from "./run-to-stop.js";
import type { GateRecord, Store } from "./store.js";
import { visitLimitAction } from "./visit-limit.js";

/** An answer about to be given, and what the log says of the stages before it. */
interface Leaving {
  graph: BlueprintIndex;
  /** The stage of the gate. */
  from: string;
  /** Whether that stage has still to end: it asked in the middle of its work. */
  working: boolean;
  /** Where the task can go from there; one entry when the answer decides it. */
  next: readonly string[];
  /** Whether an answer at the stage's gates is one the factory declares as a rework. */
  rework: boolean;
  /** The stages that have ended at least once. */
  ended: ReadonlySet<string>;
  /** The stages in the order the task first came to them. */
  order: readonly string[];
}

/** Whether the task can come to a goal, and whether it can end without passing one. */
interface Ways {
  met: boolean;
  missed: boolean;
}

/** Follows every way the task can go, each up to the first of `goals` that ends on it. */
function waysTo(leaving: Leaving, goals: ReadonlySet<string>): Ways {
  const { graph } = leaving;
  const ways: Ways = { met: false, missed: false };
  const left = new Set<string>();
  const entered = new Set<string>();
  const follow = (stage: string, to: readonly string[]): void => {
    for (const target of to) {
      if (target !== "end") {
        enter(target);
        continue;
      }
      // The end of a nested scope ends the stage that holds it.
      const holder = graph.pathTo(stage).at(-2);
      if (holder === undefined) ways.missed = true;
      else end(holder);
    }
  };
  const end = (name: string): void => {
    if (goals.has(name)) ways.met = true;
    else if (!left.has(name)) {
      left.add(name);
      follow(
        name,
        graph.stage(name).to.map((edge) => edge.to),
      );
    }
  };
  const enter = (name: string): void => {
    if (entered.has(name)) return;
    entered.add(name);
    const stage = graph.stage(name);
    if (stage.kind === "leaf") end(name);
    else
      for (const edge of stage.scope.start)
        if (edge.to === "end") end(name);
        else enter(edge.to);
  };
  follow(leaving.from, leaving.next);
  return ways;
}

/** Whether the task has been at the end of `stage` and is not on its way to it right now. */
function hasBeenAt(leaving: Leaving, stage: string): boolean {
  if (leaving.working && stage === leaving.from) return false;
  return leaving.ended.has(stage);
}

/**
 * Whether the end of `stage` is ahead. One the task has not been at is when a way leads to it. One
 * it has been at has to be come to again: every way leads there, or the task goes back to a stage
 * it first came to before that one, or a worker chooses the edge after a declared rework. That a
 * stage was visited before says nothing: after one round of a loop, every edge of it leads to one.
 */
function isAhead(leaving: Leaving, stage: string): boolean {
  const { from, working, next, order, rework } = leaving;
  if (working && stage === from) return true;
  const { met, missed } = waysTo(leaving, new Set([stage]));
  if (!met) return false;
  if (!hasBeenAt(leaving, stage) || !missed) return true;
  // A stage that just ended comes again only by a rework, whatever its place in the order.
  if (stage === from && !rework) return false;
  const [decided, ...others] = next;
  // A worker chooses the edge, from the answer: the factory's word for it is all there is.
  if (decided === undefined || others.length > 0)
    return rework || order.indexOf(stage) > order.indexOf(from);
  const back = order.indexOf(decided);
  return back !== -1 && order.indexOf(stage) > back;
}

/**
 * Whether the edges of a stage still at work read nothing of it but this gate, which is not asked
 * again in the visit. Its outputs and its other gates are still to come.
 */
function readsNothingNew(stage: Stage, gate: string): boolean {
  return stage.to.every((edge) => {
    const condition = edgeCondition(edge);
    return (
      condition === undefined ||
      (condition.of ?? stage.name) !== stage.name ||
      condition.gate === gate
    );
  });
}

/** Where the task can go from the gate with `choice`; undefined when that answer ends the task. */
export function nextFrom(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  choice: string | undefined,
): readonly string[] | undefined {
  const { phase } = store.getPosition(gate.taskId);
  if (phase.kind === "wait" && phase.limit !== undefined) {
    const action = visitLimitAction(phase.limit, choice);
    return action?.kind === "edge" ? [action.to] : undefined;
  }
  const stage = graph.stage(gate.stage);
  if (declaredCancel(stage, gate.gate, choice)) return undefined;
  const at = stage.gates.findIndex((g) => g.name === gate.gate);
  // A later gate of the stage can still change the edge.
  const last =
    gate.mode === "requested"
      ? readsNothingNew(stage, gate.gate)
      : gate.gate === RUN_TO_GATE || at === stage.gates.length - 1;
  const decided =
    last && choice !== undefined
      ? targetOf(store, gate, graph, choice)
      : undefined;
  return decided === undefined ? stage.to.map((edge) => edge.to) : [decided];
}

/** Whether `choice`, or an answer given before it in this visit of the stage, is a declared rework. */
function isRework(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  choice: string | undefined,
): boolean {
  if (gate.mode !== "completion") return false;
  const stage = graph.stage(gate.stage);
  const given = lastGateChoices(
    store.eventsOf(gate.taskId, GATE_CHOICE_EVENTS),
  ).get(gate.stage);
  return [...(given ?? []), [gate.gate, choice] as const].some(
    ([name, answer]) => declaredRework(stage, name, answer),
  );
}

/** Whether the target `to` is ahead; `been` when the task has been at it and could come to it. */
function judge(
  leaving: Leaving,
  to: string,
  blueprint: Parameters<typeof checkpointsOf>[0],
): "ahead" | "been" | "gone" {
  const stages = leaving.graph.allStages();
  if (to === NEXT_STAGE) {
    const leaves = stages.filter((s) => s.kind === "leaf").map((s) => s.name);
    const { met } = waysTo(leaving, new Set(leaves));
    return leaving.working || met ? "ahead" : "gone";
  }
  let goals = stages.filter(delivers).map((s) => s.name);
  if (to !== PULL_REQUEST) {
    const checkpoints = checkpointsOf(blueprint);
    const at = checkpoints.findIndex((c) => c.name === to);
    // The task stops at a later checkpoint when its route does not pass this one (`reachedAt`).
    const later = checkpoints.slice(at).map((c) => c.stage);
    goals = later.slice(0, 1);
    if (!goals.some((stage) => hasBeenAt(leaving, stage))) goals = later;
  }
  if (goals.some((stage) => isAhead(leaving, stage))) return "ahead";
  return goals.some(
    (stage) =>
      hasBeenAt(leaving, stage) && waysTo(leaving, new Set([stage])).met,
  )
    ? "been"
    : "gone";
}

/**
 * Why the task would not stop at `to` after `choice` at this open gate: no way from the gate leads
 * there, or the task has been there and nothing says that this answer leads back. Undefined when
 * the target is ahead.
 */
export function behindRefusal(
  store: Store,
  gate: GateRecord,
  answer: { to: string; choice: string | undefined },
): string | undefined {
  const { to, choice } = answer;
  const { digest } = factoryState(store, gate.taskId);
  const blueprint =
    digest === undefined ? undefined : factoryCopy(store, digest)?.blueprint;
  if (blueprint === undefined)
    return `the runtime holds no copy of the factory this task runs under, so it cannot tell whether the task still comes to ${targetText(to)}: answer without --to`;
  const graph = new BlueprintIndex(blueprint);
  const next = nextFrom(store, gate, graph, choice);
  if (next === undefined) return undefined;
  const stagesOf = (type: "stage.started" | "stage.ended") =>
    new Set(store.eventsOf(gate.taskId, [type]).flatMap((e) => e.stage ?? []));
  const leaving: Leaving = {
    graph,
    from: gate.stage,
    working: gate.mode === "requested",
    next,
    rework: isRework(store, gate, graph, choice),
    ended: stagesOf("stage.ended"),
    order: [...stagesOf("stage.started")],
  };
  const verdict = judge(leaving, to, { blueprint });
  if (verdict === "ahead") return undefined;
  const given = `${choice === undefined ? "this answer" : JSON.stringify(choice)} at gate ${gate.id} (${gate.gate})`;
  return verdict === "gone"
    ? `after ${given} the task does not come to ${targetText(to)} any more: name a target that is still ahead, or answer without --to`
    : `the task has already been at ${targetText(to)}, and the factory does not say that ${given} leads back to it: name a target that is still ahead (--to ${NEXT_STAGE} stops after the next stage), or answer without --to`;
}
