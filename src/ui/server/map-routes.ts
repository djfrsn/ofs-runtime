/**
 * The routes of a factory's map: the edges a stage declares, and the ways the runtime itself may
 * take from a stage, which its `to` does not name. They are read with the executor's own readers,
 * so the map says what a run does.
 */
import { type StageSettings, xofs } from "../../exec/config.js";
import { declaredCancel, onlyOnRequest } from "../../exec/edge-gate.js";
import { edgeCondition } from "../../exec/edge-when.js";
import { atVisitLimit } from "../../exec/visit-limit.js";
import type { Edge, Gate, Scope, Stage } from "../../model/types.js";
import type { MapEdgeView, MapOtherRouteView } from "./api-types.js";

export function edgeViews(edges: readonly Edge[]): MapEdgeView[] {
  const decided = edges.some((edge) => edgeCondition(edge) !== undefined);
  return edges.map((edge) => {
    const view: MapEdgeView = { to: edge.to };
    if (edge.when?.trim()) view.when = edge.when;
    if (decided && edgeCondition(edge) === undefined) view.fallback = true;
    return view;
  });
}

/**
 * Whether the answer at a gate decides where the task goes from its stage: an edge of the stage
 * reads it (`x-ofs.when`), or the scope's worker chooses among several stages after a gate that
 * takes one of several answers, which it is given with the choice.
 */
export function picksRoute(
  stage: Stage,
  gate: Gate,
  answers: readonly string[] = [],
): boolean {
  const conditions = stage.to
    .map(edgeCondition)
    .filter((condition) => condition !== undefined);
  if (conditions.length > 0)
    return conditions.some(
      (one) => one.gate === gate.name && (one.of ?? stage.name) === stage.name,
    );
  // The agent asks in the middle of its work: the answer goes to it, and it goes on.
  if (onlyOnRequest(gate)) return false;
  const going = answers.filter(
    (answer) => !declaredCancel(stage, gate.name, answer),
  );
  return going.length > 1 && new Set(stage.to.map((edge) => edge.to)).size > 1;
}

/** What sends a delivery's work back, in words. */
function reworkWords(settings: StageSettings): string {
  const causes = [
    settings.deliver?.sync === true
      ? "the change conflicts with the target branch"
      : undefined,
    settings.checks.length > 0 ? "a check of the delivery fails" : undefined,
  ].filter((cause) => cause !== undefined);
  const said = causes.join(", or ");
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}.`;
}

/**
 * The stage of `scope` that makes the proof plan again after an answer at a gate of `stage` that
 * changed the acceptance criteria (`stageToPlanAgain`): only in place of another stage.
 */
function planStage(stage: Stage, scope: Scope): string | undefined {
  if (stage.gates.length === 0) return undefined;
  const plan = Object.values(scope.stages).find(
    (one) => xofs(one.ext, `stage ${one.name}`)["proofPlan"] !== undefined,
  );
  if (plan === undefined || plan.name === stage.name) return undefined;
  const elsewhere = stage.to.some(
    (edge) => edge.to !== "end" && edge.to !== plan.name,
  );
  return elsewhere ? plan.name : undefined;
}

/** The ways a task can leave `stage` by that its `to` does not name. */
export function otherRoutes(
  stage: Stage,
  scope: Scope,
  settings: StageSettings,
): MapOtherRouteView[] {
  const routes: MapOtherRouteView[] = [];
  const limit = atVisitLimit(stage);
  if (limit.accept !== undefined) {
    const visits = `${settings.maxVisits} ${settings.maxVisits === 1 ? "visit" : "visits"}`;
    routes.push({
      by: "limit",
      to: limit.accept,
      when: `After ${visits}, when a person accepts the work as it is.`,
    });
  }
  const rework = settings.deliver?.rework;
  if (rework !== undefined)
    routes.push({ by: "rework", to: rework, when: reworkWords(settings) });
  const plan = planStage(stage, scope);
  if (plan !== undefined)
    routes.push({
      by: "replan",
      to: plan,
      when: "An answer at its gate changed the acceptance criteria, so the proof plan is made again.",
    });
  return routes;
}
