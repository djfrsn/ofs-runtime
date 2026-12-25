/**
 * What `ofs validate` says of `x-ofs.autonomy` beyond its shape: the scorer it names exists, has
 * the two labels a policy answers with and a model to be asked on, and the gate is one that has a
 * change to judge and says which of its answers ask for changes.
 */
import { diag } from "../load/codes.js";
import { isObject, isString, objectList, pointer } from "../load/json.js";
import { scorerModel } from "../measure/scorers.js";
import type {
  Diagnostic,
  EffectiveFactory,
  Gate,
  JsonObject,
  Scope,
  Stage,
} from "../model/types.js";

function xofs(ext: JsonObject): JsonObject {
  const x = ext["x-ofs"];
  return isObject(x) ? x : {};
}

/** What is wrong with the scorer the policy names; undefined when it can judge. */
function scorerProblem(
  factory: EffectiveFactory,
  judge: string,
): string | undefined {
  const { scorers } = factory.loaded;
  const scorer =
    scorers[judge] ??
    Object.values(scorers).find((s) => s.data["name"] === judge);
  if (scorer === undefined)
    return `no scorer ${JSON.stringify(judge)} in the factory`;
  const labels = objectList(scorer.data["labels"]).map((l) => l["value"]);
  if (
    labels.length !== 2 ||
    !labels.includes("no-person") ||
    !labels.includes("person")
  )
    return `the labels of scorer ${JSON.stringify(judge)} must be exactly no-person and person`;
  if (scorerModel(factory, scorer.data["model"]) === undefined)
    return `scorer ${JSON.stringify(judge)} has no model (its own \`model\`, or scorerDefaults.model)`;
  return undefined;
}

/** Whether the gate approves a proof plan, proposed criteria or a proposed change: there is no change yet to judge. */
function approvesPlan(stage: Stage, gate: Gate): boolean {
  const x = xofs(stage.ext);
  return ["proofPlan", "proposeCriteria", "proposeChange"].some((key) => {
    const setting = x[key];
    return isObject(setting) && setting["gate"] === gate.name;
  });
}

function gateProblem(
  factory: EffectiveFactory,
  stage: Stage,
  gate: Gate,
): string | undefined {
  const { autonomy, rework } = xofs(gate.ext);
  // Any other shape is reported by the schema.
  if (!isObject(autonomy) || !isString(autonomy["judge"])) return undefined;
  if (approvesPlan(stage, gate))
    return `gate ${JSON.stringify(gate.name)} approves a plan, criteria or a proposal: there is no change yet for a policy to judge`;
  if (rework === undefined)
    return `gate ${JSON.stringify(gate.name)} does not say which of its answers ask for changes (x-ofs.rework), so a person's answer could not be compared with the policy`;
  return scorerProblem(factory, autonomy["judge"]);
}

function checkScope(
  factory: EffectiveFactory,
  scope: Scope,
  at: string,
): Diagnostic[] {
  return Object.values(scope.stages).flatMap((stage) => {
    const stageAt = pointer(at, "stages", stage.name);
    const own = stage.gates.flatMap((gate) => {
      const problem = gateProblem(factory, stage, gate);
      return problem === undefined
        ? []
        : [
            diag("x-ofs/invalid-autonomy", `x-ofs.autonomy: ${problem}`, {
              file: "factory.yaml",
              pointer: pointer(
                stageAt,
                "gates",
                gate.name,
                "x-ofs",
                "autonomy",
              ),
            }),
          ];
    });
    return stage.kind === "scope"
      ? [...own, ...checkScope(factory, stage.scope, stageAt)]
      : own;
  });
}

export function checkAutonomySettings(factory: EffectiveFactory): Diagnostic[] {
  const root = factory.blueprint?.root;
  return root === undefined ? [] : checkScope(factory, root, "/blueprint");
}
