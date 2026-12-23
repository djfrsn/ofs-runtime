/**
 * Whether the target of an answer (`ofs answer --to`) is still ahead of its gate
 * (docs/execution.md, "Running to a checkpoint"). It is read from the blueprint the task runs under
 * (the runtime's copy of it) and the task's log. Only `gates.ts` needs it: a command that answers
 * no gate does not load it.
 */
import { declaredRework } from "./edge-gate.js";
import { factoryCopy } from "./factory-copy.js";
import { factoryState } from "./factory-digest.js";
import { BlueprintIndex } from "./graph.js";
import { sendsBack, targetOf } from "./rework-criteria.js";
import { NEXT_STAGE, PULL_REQUEST, RUN_TO_GATE, targetText } from "./run-to.js";
import { checkpointsOf, delivers, type Checkpoint } from "./run-to-stop.js";
import type { GateRecord, Store } from "./store.js";
import { visitLimitAction } from "./visit-limit.js";

/** The stages whose end is the target `to`. */
function goalsOf(
  to: string,
  graph: BlueprintIndex,
  checkpoints: readonly Checkpoint[],
): Set<string> {
  const stages = graph.allStages();
  if (to === NEXT_STAGE)
    return new Set(stages.filter((s) => s.kind === "leaf").map((s) => s.name));
  if (to === PULL_REQUEST)
    return new Set(stages.filter(delivers).map((s) => s.name));
  return new Set(checkpoints.filter((c) => c.name === to).map((c) => c.stage));
}

/** The ways a task can go: the goals it comes to first, and whether it can end without any. */
interface Ways {
  met: Set<string>;
  missed: boolean;
}

/** Follows every way from the end of `from`, first to one of `targets`, up to the first goal. */
function waysFrom(
  graph: BlueprintIndex,
  from: string,
  targets: readonly string[],
  goals: ReadonlySet<string>,
): Ways {
  const ways: Ways = { met: new Set(), missed: false };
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
    if (goals.has(name)) ways.met.add(name);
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
  follow(from, targets);
  return ways;
}

/** Where the task can go from the gate with `choice`; undefined when that answer ends the task. */
function nextFrom(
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
  const at = stage.gates.findIndex((g) => g.name === gate.gate);
  // A later gate of the stage can still change the edge.
  const last = gate.gate === RUN_TO_GATE || at === stage.gates.length - 1;
  const decided =
    last && choice !== undefined
      ? targetOf(store, gate, graph, choice)
      : undefined;
  return decided === undefined ? stage.to.map((edge) => edge.to) : [decided];
}

/** Whether the answer sends the work back, as far as the factory says so. */
function leadsBack(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  choice: string | undefined,
): boolean {
  // The answer at a visit limit names the stage that comes next: `nextFrom` holds all it says.
  if (gate.mode === "limit" || choice === undefined) return false;
  return (
    declaredRework(graph.stage(gate.stage), gate.gate, choice) ||
    sendsBack(store, gate, graph, choice)
  );
}

/**
 * Why the task would not stop at `to` after `choice` at this open gate: no way from the gate leads
 * there, or the task has been there and nothing says that this answer leads back. Undefined when
 * the target is ahead. A route that can pass by a checkpoint the task has not been at is no
 * reason: it stops at the next one (`reachedAt`).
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
  const goals = goalsOf(to, graph, checkpointsOf({ blueprint }));
  // A stage that asked in the middle of its work has not ended yet.
  if (gate.mode === "requested" && goals.has(gate.stage)) return undefined;
  const next = nextFrom(store, gate, graph, choice);
  if (next === undefined) return undefined;
  const { met, missed } = waysFrom(graph, gate.stage, next, goals);
  const given = choice === undefined ? "this answer" : JSON.stringify(choice);
  if (met.size === 0)
    return `after ${given} at gate ${gate.id} (${gate.gate}) the task does not come to ${targetText(to)} any more: name a target that is still ahead, or answer without --to`;
  if (to === NEXT_STAGE || !missed) return undefined;
  const ended = new Set(
    store.eventsOf(gate.taskId, ["stage.ended"]).map((e) => e.stage),
  );
  if ([...met].some((stage) => !ended.has(stage))) return undefined;
  return leadsBack(store, gate, graph, choice)
    ? undefined
    : `the task has already been at ${targetText(to)}, and the factory does not say that ${given} at gate ${gate.id} (${gate.gate}) leads back to it: name a target that is still ahead (--to ${NEXT_STAGE} stops after the next stage), or answer without --to`;
}
