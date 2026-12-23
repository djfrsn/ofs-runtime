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

/** Whether `choice` at the gate leads back to a stage the task has already been in. */
function sendsBack(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  choice: string,
): boolean {
  const { taskId, stage } = gate;
  const choices = new Map(
    lastGateChoices(store.eventsOf(taskId, GATE_CHOICE_EVENTS)),
  );
  choices.set(stage, new Map(choices.get(stage)).set(gate.gate, choice));
  const target = decidedTarget(
    graph.stage(stage),
    store.outputs(taskId),
    choices,
  );
  return (
    target !== undefined &&
    target !== "end" &&
    store.visitCount(taskId, target) > 0
  );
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
  if (choice !== undefined && sendsBack(store, gate, graph, choice))
    return undefined;
  const back = (gate.answers ?? []).filter((answer) =>
    sendsBack(store, gate, graph, answer),
  );
  const given =
    choice === undefined
      ? "an answer without a choice"
      : `the choice ${JSON.stringify(choice)}`;
  const which =
    back.length === 0
      ? "no declared answer of this gate does, by an edge the runtime follows itself"
      : `only ${back.join(", ")} does`;
  return `criteria can be given only with a choice that sends the task back to work, and ${given} at gate ${gate.id} (${gate.gate}) does not: ${which}`;
}
