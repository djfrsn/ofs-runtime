/**
 * The rules of `x-ofs.atVisitLimit` (docs/execution.md): the gate a stage opens when it reaches
 * its visit limit, and the forward edge the answer `accept` takes. They run on the expanded graph,
 * because `accept` names a stage of the limited stage's own scope, and a scope is only complete
 * after `extends` and the imports are resolved.
 *
 * The names of the gates the runtime opens are checked here too: no factory may declare a gate of
 * such a name, so an edge condition on a gate's answer always reads the factory's own gate.
 */
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  Scope,
} from "../model/types.js";
import { diag } from "./codes.js";
import { isObject, isString, pointer } from "./json.js";
import { RUN_TO_GATE } from "../exec/run-to.js";
import { VISIT_LIMIT_GATE } from "../exec/visit-limit-types.js";

const KEY = "x-ofs";

/** `x-ofs.atVisitLimit` of a stage, as written; undefined when the stage declares none. */
function setting(ext: Record<string, Json>): Record<string, Json> | undefined {
  const value = ext[KEY];
  const atLimit = isObject(value) ? value["atVisitLimit"] : undefined;
  return isObject(atLimit) ? atLimit : undefined;
}

/** `gate: true` without `accept`, and `accept` beside `gate: false`. `accept` alone opens the gate. */
function gateAndAccept(
  atLimit: Record<string, Json>,
  stage: string,
  at: string,
  file: string,
): Diagnostic[] {
  // No `gate` agrees with any `accept`; one that is not a boolean is the schema's to report.
  if (atLimit["gate"] !== true && atLimit["gate"] !== false) return [];
  const gate = atLimit["gate"];
  const accept = isString(atLimit["accept"]) ? atLimit["accept"] : undefined;
  if (gate === (accept !== undefined)) return [];
  const message = gate
    ? `x-ofs.atVisitLimit of stage ${JSON.stringify(stage)} opens a gate but names no accept target: the gate offers the answer \`accept\`, which takes the forward edge of this stage, so name a stage of the same scope or \`end\``
    : `x-ofs.atVisitLimit of stage ${JSON.stringify(stage)} names an accept target and says \`gate: false\`: remove \`gate\` to have the gate opened, or remove \`accept\` to have the task fail`;
  return [
    diag("x-ofs/at-visit-limit-gate-accept", message, {
      file,
      pointer: pointer(at, KEY, "atVisitLimit", gate ? "gate" : "accept"),
    }),
  ];
}

/** `accept` names `end`, or a stage of the limited stage's own scope, and never the stage itself. */
function acceptTarget(
  atLimit: Record<string, Json>,
  stage: string,
  scope: Scope,
  at: string,
  file: string,
): Diagnostic[] {
  const accept = atLimit["accept"];
  if (!isString(accept) || accept === "end") return [];
  const where = { file, pointer: pointer(at, KEY, "atVisitLimit", "accept") };
  if (accept === stage) {
    return [
      diag(
        "x-ofs/at-visit-limit-accept-self",
        `x-ofs.atVisitLimit.accept of stage ${JSON.stringify(stage)} is the stage itself: accepting would enter the stage that just reached its limit. Name the stage the work goes on to, or \`end\``,
        where,
      ),
    ];
  }
  if (scope.stages[accept] !== undefined) return [];
  return [
    diag(
      "x-ofs/at-visit-limit-accept-unknown",
      `x-ofs.atVisitLimit.accept of stage ${JSON.stringify(stage)} names ${JSON.stringify(accept)}, which is no stage of its scope ${JSON.stringify(scope.name)}: the runtime takes it as an edge of that scope, so it must be a stage beside this one, or \`end\``,
      where,
    ),
  ];
}

/** The names of the runtime's own gates, and when it opens each. */
const RESERVED = new Map([
  [VISIT_LIMIT_GATE, "when a stage reaches its visit limit"],
  [RUN_TO_GATE, "where a task has run as far as an answer said"],
]);

/** A gate of a name the runtime keeps for a gate of its own. */
function reservedGateNames(
  gates: readonly { name: string }[],
  stage: string,
  at: string,
  file: string,
): Diagnostic[] {
  return gates
    .filter((gate) => RESERVED.has(gate.name))
    .map((gate) =>
      diag(
        "x-ofs/gate-name-reserved",
        `stage ${JSON.stringify(stage)} declares a gate named ${JSON.stringify(gate.name)}: that name belongs to the gate the runtime opens ${RESERVED.get(gate.name)}, and an edge condition on a gate's answer could not tell the two apart`,
        { file, pointer: pointer(at, "gates", gate.name) },
      ),
    );
}

/**
 * Every stage of the expanded graph: its `x-ofs.atVisitLimit` and the names of its gates.
 */
export function checkVisitLimits(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const walk = (scope: Scope, at: string): void => {
    for (const stage of Object.values(scope.stages)) {
      const stageAt = pointer(at, "stages", stage.name);
      out.push(...reservedGateNames(stage.gates, stage.name, stageAt, file));
      const atLimit = setting(stage.ext);
      if (atLimit !== undefined) {
        out.push(...gateAndAccept(atLimit, stage.name, stageAt, file));
        out.push(...acceptTarget(atLimit, stage.name, scope, stageAt, file));
      }
      if (stage.kind === "scope") walk(stage.scope, stageAt);
    }
  };
  if (effective.blueprint) walk(effective.blueprint.root, "/blueprint");
  return out;
}
