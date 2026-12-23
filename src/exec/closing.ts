/**
 * Whether a task has only closing work left: nothing that an agent, a person or a check decides
 * is ahead of it any more (docs/execution.md, "When only closing work is left").
 *
 * It is read from the task's durable position and its log, over the blueprint the task runs
 * under: the answered gate it leaves, then every edge from there. The answer is yes only when the
 * runtime itself follows each of those edges, by a list of one edge or by conditions, up to the
 * end of the task, and no gate is declared on the way. A stage of any kind ahead, a command stage
 * included, is a no: what it runs is work of the factory's files, not the closing of a task.
 */
import type { EffectiveFactory } from "../model/types.js";
import { GATE_CHOICE_EVENTS, lastGateChoices } from "./edge-gate.js";
import { decidedTarget } from "./edge-output.js";
import { reopenUnverifiedGate } from "./gate-check.js";
import { BlueprintIndex } from "./graph.js";
import type { Phase, Position } from "./position.js";
import {
  ITERATE,
  RUN_TO_EVENTS,
  RUN_TO_GATE,
  standingRunTo,
} from "./run-to.js";
import { checkpointsOf, reachedAt } from "./run-to-stop.js";
import type { Store } from "./store.js";
import { visitLimitAction } from "./visit-limit.js";

/** Where the task stands: at the edges of a stage, or with the edge from it already decided. */
interface Leaving {
  from: string;
  /** The target a person's answer at the visit-limit gate decided. */
  to?: string;
}

/** What the walk below reads. */
interface Walk {
  store: Store;
  taskId: string;
  graph: BlueprintIndex;
}

/**
 * The stage the task leaves; `stopped` when a person's answer ends the task here; undefined when
 * something of the stage is still to be decided.
 */
function leaving(
  walk: Walk,
  position: Position,
): Leaving | "stopped" | undefined {
  const { phase } = position;
  if (phase.kind === "edges")
    return phase.from === undefined ? undefined : { from: phase.from };
  if (phase.kind !== "wait") return undefined;
  const gate = walk.store.getGate(phase.gateId);
  if (gate === undefined || gate.status === "open") return undefined;
  // An answer only the gate's row holds is none: the gate opens again (decision 254).
  if (reopenUnverifiedGate(walk.store, walk.taskId, gate, position))
    return undefined;
  if (phase.mode === "limit") return afterLimit(phase, gate.choice);
  // `iterate` where the task had run as far as it was told to: the stage runs again.
  if (phase.gate === RUN_TO_GATE && gate.choice === ITERATE) return undefined;
  // A gate the stage asked for in the middle of its work: its agent goes on after the answer.
  if (phase.mode === "requested" || !walk.graph.hasStage(phase.stage))
    return undefined;
  const more = walk.graph
    .stage(phase.stage)
    .gates.slice(phase.index + 1)
    .some((next) => !phase.skip.includes(next.name));
  return more ? undefined : { from: phase.stage };
}

/** What the answer at the runtime's own visit-limit gate leads to. */
function afterLimit(
  phase: Extract<Phase, { kind: "wait" }>,
  choice: string | undefined,
): Leaving | "stopped" | undefined {
  const pending = phase.limit;
  const action = pending && visitLimitAction(pending, choice);
  if (pending === undefined || action === undefined) return undefined;
  if (action.kind === "stop") return "stopped";
  return { from: pending.from, to: action.to };
}

/** Whether the unfinished task has only closing work left under `factory`, the one it runs under. */
export function onlyClosingLeft(
  store: Store,
  taskId: string,
  factory: EffectiveFactory,
): boolean {
  const walk: Walk = { store, taskId, graph: BlueprintIndex.of(factory) };
  const position = store.getPosition(taskId);
  let at = leaving(walk, position);
  if (at === "stopped") return true;
  let runTo = standingRunTo(store.eventsOf(taskId, RUN_TO_EVENTS));
  const checkpoints = checkpointsOf(factory);
  // From the innermost scope outwards: the end of a scope ends the stage that holds it.
  for (const frame of position.stack.toReversed()) {
    if (at === undefined) return false;
    // Where the task stops because it has run as far as it was told to, a person decides.
    if (at.to === undefined && walk.graph.hasStage(at.from)) {
      const left = walk.graph.stage(at.from);
      if (reachedAt(runTo, left, checkpoints) !== undefined) return false;
    }
    const target =
      at.to ??
      (walk.graph.hasStage(at.from)
        ? decidedTarget(
            walk.graph.stage(at.from),
            store.outputs(taskId),
            lastGateChoices(store.eventsOf(taskId, GATE_CHOICE_EVENTS)),
          )
        : undefined);
    if (target !== "end") return false;
    if (frame.wrapperVisit === undefined) return true;
    const holder = walk.graph.stage(frame.scope);
    runTo = runTo && { ...runTo, ended: [...runTo.ended, holder.name] };
    at = holder.gates.length > 0 ? undefined : { from: holder.name };
  }
  return false;
}
