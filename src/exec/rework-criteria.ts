/**
 * Whether an answer may replace a task's acceptance criteria (`ofs answer --criteria`,
 * docs/cli.md): only one that sends the task back to work. That is read from the blueprint the
 * task runs under (the runtime's copy of it) and the task's log: with this choice the runtime
 * itself follows an edge from the gate's stage to a stage the task has already been in.
 */
import { GATE_CHOICE_EVENTS, lastGateChoices } from "./edge-gate.js";
import { decidedTarget } from "./edge-output.js";
import { factoryCopy } from "./factory-copy.js";
import { factoryState } from "./factory-digest.js";
import { BlueprintIndex } from "./graph.js";
import type { GateRecord, Store } from "./store.js";

/** The blueprint the task runs under, from the runtime's copy; undefined without one. */
function blueprintOf(store: Store, taskId: string): BlueprintIndex | undefined {
  const { digest } = factoryState(store, taskId);
  if (digest === undefined) return undefined;
  const blueprint = factoryCopy(store, digest)?.blueprint;
  return blueprint === undefined ? undefined : new BlueprintIndex(blueprint);
}

/** Where the runtime itself goes with `choice` at the gate; undefined when a worker chooses. */
function targetOf(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  choice: string,
): string | undefined {
  const { taskId, stage } = gate;
  const choices = new Map(
    lastGateChoices(store.eventsOf(taskId, GATE_CHOICE_EVENTS)),
  );
  choices.set(stage, new Map(choices.get(stage)).set(gate.gate, choice));
  return decidedTarget(graph.stage(stage), store.outputs(taskId), choices);
}

/** Whether `target` is a stage the task has already been in. */
function visited(store: Store, taskId: string, target: string | undefined) {
  return (
    target !== undefined &&
    target !== "end" &&
    store.visitCount(taskId, target) > 0
  );
}

/** Whether `choice` at the gate leads back to a stage the task has already been in. */
function sendsBack(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  choice: string,
): boolean {
  return visited(store, gate.taskId, targetOf(store, gate, graph, choice));
}

/** Why an answer with `choice` at this open gate may not carry criteria; undefined when it may. */
export function reworkCriteriaRefusal(
  store: Store,
  gate: GateRecord,
  choice: string | undefined,
): string | undefined {
  const refused = `gate ${gate.id} (${gate.gate}) takes no new criteria`;
  if (gate.mode === "limit")
    return `${refused}: it is the gate at a stage's visit limit, and none of its answers is a rework`;
  if (gate.mode === "requested")
    return `${refused}: stage ${gate.stage} asked for it in the middle of its work and goes on after any answer`;
  const graph = blueprintOf(store, gate.taskId);
  if (graph === undefined || !graph.hasStage(gate.stage))
    return `${refused}: the runtime holds no copy of the factory this task runs under, so it cannot tell which answer sends the task back to work`;
  const target =
    choice === undefined ? undefined : targetOf(store, gate, graph, choice);
  if (visited(store, gate.taskId, target)) return undefined;
  const back = (gate.answers ?? []).filter((answer) =>
    sendsBack(store, gate, graph, answer),
  );
  const given =
    choice === undefined
      ? "an answer without a choice"
      : `the choice ${JSON.stringify(choice)}`;
  // An edge into a stage the task has not been in is refused like a step forward, which it
  // cannot be told from; the refusal names that stage, so a first rework into a repair stage
  // of its own is not read as "this gate has no answer that leads back".
  const unvisited = target !== undefined && target !== "end";
  const where = unvisited
    ? ` (it leads to stage ${target}, which the task has not been in yet, and only a stage it has been in counts as back)`
    : "";
  const none = unvisited
    ? "no declared answer of this gate does yet"
    : "no declared answer of this gate does, by an edge the runtime follows itself";
  const which = back.length === 0 ? none : `only ${back.join(", ")} does`;
  return `criteria can be given only with a choice that sends the task back to work, and ${given} at gate ${gate.id} (${gate.gate}) does not${where}: ${which}`;
}
