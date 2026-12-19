/**
 * Static checks of the proof settings at `ofs validate` (on the expanded graph, so stages and
 * gates from shared components count).
 */
import { diag, type Location } from "../load/codes.js";
import { pointer } from "../load/json.js";
import type {
  Diagnostic,
  EffectiveFactory,
  Gate,
  Json,
  JsonObject,
  Scope,
  Stage,
} from "../model/types.js";

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function xofs(ext: JsonObject): JsonObject {
  const v = ext["x-ofs"];
  return isObject(v) ? v : {};
}

function stages(
  scope: Scope,
  at: string,
  out: Array<{ stage: Stage; pointer: string }>,
): void {
  for (const stage of Object.values(scope.stages)) {
    const p = pointer(at, "stages", stage.name);
    out.push({ stage, pointer: p });
    if (stage.kind === "scope") stages(stage.scope, p, out);
  }
}

/** The plan gate's answers must include the approving ones, and the gate must always open. */
function planGateDiagnostics(
  gate: Gate,
  plan: JsonObject,
  where: Location,
): Diagnostic[] {
  const out: Diagnostic[] = [];
  const gx = xofs(gate.ext);
  if (
    (gate.when !== undefined && gate.when.trim() !== "") ||
    gx["openIf"] !== undefined
  ) {
    out.push(
      diag(
        "proof/invalid-plan-gate",
        `gate ${JSON.stringify(gate.name)} approves the proof plan, so it must always open: remove its \`when\` or \`x-ofs.openIf\``,
        where,
      ),
    );
  }
  const answers = Array.isArray(gx["answers"])
    ? gx["answers"].filter((a): a is string => typeof a === "string")
    : undefined;
  if (!answers || answers.length === 0) {
    out.push(
      diag(
        "proof/invalid-plan-gate",
        `gate ${JSON.stringify(gate.name)} approves the proof plan, so it needs \`x-ofs.answers\` (the first one approves unless \`proofPlan.approve\` says otherwise)`,
        where,
      ),
    );
  } else if (
    Array.isArray(plan["approve"]) &&
    plan["approve"].some((a) => typeof a !== "string" || !answers.includes(a))
  ) {
    out.push(
      diag(
        "proof/invalid-plan-gate",
        `x-ofs.proofPlan.approve must list answers of gate ${JSON.stringify(gate.name)} (${answers.join(", ")})`,
        where,
      ),
    );
  }
  return out;
}

/** What is wrong with a stage's `x-ofs.proofPlan` (the schema reports its shape). */
function planStageDiagnostics(
  stage: Stage,
  at: string,
  file: string,
): Diagnostic[] {
  const plan = xofs(stage.ext)["proofPlan"];
  const where = { file, pointer: pointer(at, "x-ofs", "proofPlan") };
  if (!isObject(plan) || typeof plan["gate"] !== "string") return []; // the schema reports the shape
  if (stage.kind !== "leaf") {
    return [
      diag(
        "proof/invalid-plan-gate",
        `x-ofs.proofPlan is only for leaf stages; ${JSON.stringify(stage.name)} is a nested scope`,
        where,
      ),
    ];
  }
  const gate = stage.gates.find((g) => g.name === plan["gate"]);
  if (!gate) {
    return [
      diag(
        "proof/invalid-plan-gate",
        `x-ofs.proofPlan.gate ${JSON.stringify(plan["gate"])} is not a gate of stage ${JSON.stringify(stage.name)}`,
        where,
      ),
    ];
  }
  return planGateDiagnostics(gate, plan, where);
}

/** What is wrong with a stage that sets `x-ofs.evidence: collect`, or undefined. */
function evidenceStageDiagnostic(
  stage: Stage,
  where: Location,
  planStageCount: number,
  commitOff: boolean,
): Diagnostic | undefined {
  if (stage.kind !== "leaf")
    return diag(
      "proof/invalid-evidence-stage",
      `x-ofs.evidence is only for leaf stages; ${JSON.stringify(stage.name)} is a nested scope`,
      where,
    );
  if (xofs(stage.ext)["proofPlan"] !== undefined)
    return diag(
      "proof/invalid-evidence-stage",
      `stage ${JSON.stringify(stage.name)} cannot both plan the proof and collect its evidence: the plan is approved before implementation starts`,
      where,
    );
  if (planStageCount === 0)
    return diag(
      "proof/invalid-evidence-stage",
      `stage ${JSON.stringify(stage.name)} collects evidence, but no stage sets x-ofs.proofPlan`,
      where,
    );
  if (commitOff)
    return diag(
      "proof/invalid-evidence-stage",
      `stage ${JSON.stringify(stage.name)} collects evidence on the committed work, but x-ofs.defaults.commit is off`,
      where,
    );
  return undefined;
}

export function checkProofSettings(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  if (!effective.blueprint) return [];
  const all: Array<{ stage: Stage; pointer: string }> = [];
  stages(effective.blueprint.root, "/blueprint", all);
  const out: Diagnostic[] = [];
  const planStages = all.filter(
    (s) => xofs(s.stage.ext)["proofPlan"] !== undefined,
  );

  for (const { stage, pointer: at } of planStages)
    out.push(...planStageDiagnostics(stage, at, file));

  const commitOff = (() => {
    const d = xofs(effective.ext)["defaults"];
    return isObject(d) && d["commit"] === "off";
  })();
  for (const { stage, pointer: at } of all) {
    if (xofs(stage.ext)["evidence"] !== "collect") continue;
    const where = { file, pointer: pointer(at, "x-ofs", "evidence") };
    const problem = evidenceStageDiagnostic(
      stage,
      where,
      planStages.length,
      commitOff,
    );
    if (problem) out.push(problem);
  }
  return out;
}
