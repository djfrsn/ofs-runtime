/**
 * Whether an answer may carry acceptance criteria: one that approves criteria the factory
 * proposed (docs/review.md, at the end of this file), and otherwise only one that replaces a
 * task's acceptance criteria (`ofs answer --criteria`,
 * docs/cli.md): only one that sends the task back to work. That is read from the blueprint the
 * task runs under (the runtime's copy of it) and the task's log: with this choice the runtime
 * itself follows an edge from the gate's stage to a stage the task entered no later than that
 * one (`isBehind`), or the gate declares the answer as a rework.
 */
import {
  declaredCancel,
  declaredRework,
  isBehind,
  STAGE_START_EVENTS,
} from "./edge-gate.js";
import {
  CRITERIA_EVENTS,
  criteriaProposal,
  type CriteriaProposal,
} from "./answerer.js";
import { decidedTarget, edgeFacts } from "./edge-output.js";
import { overCriteriaLimit } from "./criteria.js";
import { factoryCopy } from "./factory-copy.js";
import { factoryState } from "./factory-digest.js";
import { BlueprintIndex } from "./graph.js";
import { RUN_TO_GATE } from "./run-to.js";
import type { GateRecord, Store } from "./store.js";

/** The blueprint the task runs under, from the runtime's copy; undefined without one. */
function blueprintOf(store: Store, taskId: string): BlueprintIndex | undefined {
  const { digest } = factoryState(store, taskId);
  if (digest === undefined) return undefined;
  const blueprint = factoryCopy(store, digest)?.blueprint;
  return blueprint === undefined ? undefined : new BlueprintIndex(blueprint);
}

/** Where the runtime itself goes with `choice` at the gate; undefined when a worker chooses. */
export function targetOf(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  choice: string,
): string | undefined {
  const { taskId, stage } = gate;
  const facts = edgeFacts(store, taskId);
  const gates = new Map(facts.gates);
  gates.set(stage, new Map(gates.get(stage)).set(gate.gate, choice));
  return decidedTarget(graph.stage(stage), { ...facts, gates });
}

/**
 * Whether `choice` at the gate sends the task back to work: its edge, which the runtime follows
 * itself, leads to a stage the task entered no later than the gate's own (`isBehind`), or the
 * gate declares the answer as a rework.
 */
function sendsBack(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  choice: string,
): boolean {
  if (declaredCancel(graph.stage(gate.stage), gate.gate, choice)) return false;
  const target = targetOf(store, gate, graph, choice);
  if (target === undefined || target === "end") return false;
  return (
    declaredRework(graph.stage(gate.stage), gate.gate, choice) ||
    isBehind(
      store.eventsOf(gate.taskId, STAGE_START_EVENTS),
      gate.stage,
      target,
    )
  );
}

/**
 * Why new criteria cannot be taken in a task with a proof plan: the stage that makes the plan is
 * not one the gate's edge can enter, so the old plan's proofs would run against criteria they
 * were not made for. Undefined for a task without a plan and when that stage can be entered:
 * the task then goes through it first (`stageToPlanAgain` in `src/proof/hooks.ts`).
 */
function planOutOfReach(
  store: Store,
  gate: GateRecord,
  graph: BlueprintIndex,
  refused: string,
): string | undefined {
  const plan = store.eventsOf(gate.taskId, ["proof.plan.recorded"]).at(-1);
  if (plan?.stage === undefined) return undefined;
  if (graph.siblingsOf(gate.stage).includes(plan.stage)) return undefined;
  return `${refused}: the task has a proof plan from stage ${plan.stage}, and no edge of stage ${gate.stage} can enter that stage (it is in another scope), so no plan could be made for the new criteria before the old plan's proofs run again. Answer without new criteria, or cancel the task and start one with them`;
}

/**
 * Why an answer may not leave the task with `count` criteria: the factory the task runs under
 * allows fewer (`x-ofs.request.maxCriteria`). Undefined otherwise.
 */
export function criteriaLimitRefusal(
  store: Store,
  taskId: string,
  count: number,
): string | undefined {
  const { digest } = factoryState(store, taskId);
  const ext =
    digest === undefined ? undefined : factoryCopy(store, digest)?.ext;
  return ext === undefined ? undefined : overCriteriaLimit(ext, count);
}

/** Why an answer with `choice` at this open gate may not carry criteria; undefined when it may. */
function reworkCriteriaRefusal(
  store: Store,
  gate: GateRecord,
  choice: string | undefined,
): string | undefined {
  const refused = `gate ${gate.id} (${gate.gate}) takes no new criteria`;
  if (gate.mode === "limit")
    return `${refused}: it is the gate at a stage's visit limit, and none of its answers is a rework`;
  if (gate.gate === RUN_TO_GATE)
    return `${refused}: it is the gate where the task had run as far as it was told to, and neither of its answers is a rework`;
  if (gate.mode === "requested")
    return `${refused}: stage ${gate.stage} asked for it in the middle of its work, and none of its answers is a rework`;
  const graph = blueprintOf(store, gate.taskId);
  if (graph === undefined || !graph.hasStage(gate.stage))
    return `${refused}: the runtime holds no copy of the factory this task runs under, so it cannot tell which answer sends the task back to work`;
  const target =
    choice === undefined ? undefined : targetOf(store, gate, graph, choice);
  if (choice !== undefined && sendsBack(store, gate, graph, choice))
    return planOutOfReach(store, gate, graph, refused);
  const back = (gate.answers ?? []).filter((answer) =>
    sendsBack(store, gate, graph, answer),
  );
  const given =
    choice === undefined
      ? "an answer without a choice"
      : `the choice ${JSON.stringify(choice)}`;
  // An edge into a stage that comes after the gate's own is refused like a step forward, which
  // it cannot be told from; the refusal names that stage and the key that says otherwise, so a
  // rework into a repair stage of its own is not read as "this gate has no answer that leads
  // back".
  const ahead = target !== undefined && target !== "end";
  const where = ahead
    ? ` (it leads to stage ${target}, which comes after stage ${gate.stage} in this task, and only a stage the task entered no later than the gate's own counts as back, unless the factory declares the answer in the gate's x-ofs.rework)`
    : "";
  const none = ahead
    ? "no declared answer of this gate does"
    : "no declared answer of this gate does, by an edge the runtime follows itself";
  const which = back.length === 0 ? none : `only ${back.join(", ")} does`;
  return `criteria can be given only with a choice that sends the task back to work, and ${given} at gate ${gate.id} (${gate.gate}) does not${where}: ${which}`;
}

/** The proposal that waits for an answer at this open gate; undefined at any other gate. */
function proposalAt(
  store: Store,
  gate: GateRecord,
): CriteriaProposal | undefined {
  if (gate.mode !== "completion") return undefined;
  const offer = criteriaProposal(store.eventsOf(gate.taskId, CRITERIA_EVENTS));
  return offer?.waiting === true &&
    offer.stage === gate.stage &&
    offer.gate === gate.gate
    ? offer
    : undefined;
}

/**
 * Why an answer with `choice` at this open gate may not carry criteria; undefined when it may:
 * it approves a proposal that waits there, or it sends the task back to work. The one rule, for
 * the answer itself (`gates.ts`) and for whoever asks before answering.
 */
export function criteriaRefusalAt(
  store: Store,
  gate: GateRecord,
  choice: string | undefined,
): string | undefined {
  const proposal = proposalAnswer(store, gate, choice, true);
  return proposal === undefined
    ? reworkCriteriaRefusal(store, gate, choice)
    : proposal.refused;
}

/**
 * What an answer at a gate that approves a proposal does to the criteria. `approves` is the
 * proposal when `choice` approves it: the answer then puts the list in force, as it is or with
 * the changes the answer carries. `refused` is why the answer cannot be taken: criteria with an
 * answer that does not approve, or an approval of nothing. Undefined at any other gate.
 */
export function proposalAnswer(
  store: Store,
  gate: GateRecord,
  choice: string | undefined,
  carries: boolean,
): { approves?: CriteriaProposal; refused?: string } | undefined {
  const offer = proposalAt(store, gate);
  if (offer === undefined) return undefined;
  const approve = offer.approve ?? [];
  if (choice === undefined || !approve.includes(choice))
    return carries
      ? {
          refused: `gate ${gate.id} (${gate.gate}) takes criteria only with an answer that approves the proposal (${approve.join(", ")})`,
        }
      : {};
  if (!carries && offer.criteria.length === 0)
    return {
      refused: `nothing is proposed at gate ${gate.id} (${gate.gate}), so ${choice} needs the criteria: give them with --criteria <file> or --add-criterion <text>`,
    };
  return { approves: offer };
}
