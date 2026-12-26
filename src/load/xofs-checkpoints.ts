/**
 * The rules of running to a checkpoint (docs/execution.md): the checkpoints a factory names on its
 * blueprint (`x-ofs.checkpoints`) and the gates an earlier approval may answer
 * (`x-ofs.preApprovable`). They run on the expanded graph, because a checkpoint may name a stage
 * an import brings.
 */
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  Scope,
  Stage,
} from "../model/types.js";
import { type StageWays, waysOut } from "../exec/stage-ways.js";
import { NEXT_STAGE, PULL_REQUEST } from "../exec/run-to.js";
import { diag } from "./codes.js";
import { isObject, isString, pointer } from "./json.js";
import { checkStates } from "./xofs-states.js";

const KEY = "x-ofs";

const extension = (ext: Record<string, Json>): Record<string, Json> => {
  const value = ext[KEY];
  return isObject(value) ? value : {};
};

/** The gate a setting of the stage names, for the settings whose answer approves what was written. */
function gateOf(
  stage: Stage,
  key: "proofPlan" | "proposeCriteria" | "proposeChange",
): Json | undefined {
  const value = extension(stage.ext)[key];
  return isObject(value) ? value["gate"] : undefined;
}

/** `x-ofs.preApprovable` of each gate of the stage. */
function preApprovable(stage: Stage, at: string, file: string): Diagnostic[] {
  return stage.gates.flatMap((gate) => {
    const settings = extension(gate.ext);
    const answer = settings["preApprovable"];
    // Another type is the schema's to report.
    if (!isString(answer)) return [];
    const where = {
      file,
      pointer: pointer(at, "gates", gate.name, KEY, "preApprovable"),
    };
    const named = `gate ${JSON.stringify(gate.name)} of stage ${JSON.stringify(stage.name)}`;
    const out: Diagnostic[] = [];
    const { answers, rework } = settings;
    if (!Array.isArray(answers) || !answers.includes(answer))
      out.push(
        diag(
          "gate/pre-approvable-answer",
          `x-ofs.preApprovable of ${named} is ${JSON.stringify(answer)}, which is not one of its x-ofs.answers`,
          where,
        ),
      );
    else if (Array.isArray(rework) && rework.includes(answer))
      out.push(
        diag(
          "gate/pre-approvable-answer",
          `x-ofs.preApprovable of ${named} is ${JSON.stringify(answer)}, which its x-ofs.rework sends back to work: name an answer that lets the task go on`,
          where,
        ),
      );
    for (const key of [
      "proofPlan",
      "proposeCriteria",
      "proposeChange",
    ] as const)
      if (gateOf(stage, key) === gate.name)
        out.push(
          diag(
            "gate/pre-approvable-not-allowed",
            `${named} is the gate of x-ofs.${key}: a person reads what the stage wrote before they approve it, so no earlier approval may answer it. Remove x-ofs.preApprovable`,
            where,
          ),
        );
    return out;
  });
}

/** `x-ofs.checkpoints`: each names a stage, and a name no other target has. */
function checkpoints(
  list: Json | undefined,
  stages: ReadonlyMap<string, unknown>,
  file: string,
): Diagnostic[] {
  if (!Array.isArray(list)) return [];
  const out: Diagnostic[] = [];
  const names = new Set([NEXT_STAGE, PULL_REQUEST]);
  for (const [index, entry] of list.entries()) {
    if (!isObject(entry)) continue;
    const { name, stage } = entry;
    const at = pointer("/blueprint", KEY, "checkpoints", String(index));
    if (isString(name)) {
      if (names.has(name))
        out.push(
          diag(
            "x-ofs/checkpoint-name",
            name === NEXT_STAGE || name === PULL_REQUEST
              ? `a checkpoint is named ${JSON.stringify(name)}, which is a target every factory has (ofs answer --to ${name}): give it another name`
              : `two checkpoints are named ${JSON.stringify(name)}: ofs answer --to could not tell them apart`,
            { file, pointer: pointer(at, "name") },
          ),
        );
      names.add(name);
    }
    if (isString(stage) && !stages.has(stage))
      out.push(
        diag(
          "x-ofs/checkpoint-unknown-stage",
          `checkpoint ${JSON.stringify(name ?? null)} names stage ${JSON.stringify(stage)}, which the blueprint does not have`,
          { file, pointer: pointer(at, "stage") },
        ),
      );
  }
  return out;
}

/**
 * The checkpoints of the blueprint, the pre-approvable gates of every stage, and the states of the
 * factory (`xofs-states.ts`), which name the same stages.
 */
export function checkCheckpoints(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  const { blueprint } = effective;
  if (!blueprint) return checkStates(effective.ext, new Map(), file);
  const out: Diagnostic[] = [];
  const stages = new Map<string, StageWays>();
  const walk = (scope: Scope, at: string): void => {
    for (const stage of Object.values(scope.stages)) {
      const stageAt = pointer(at, "stages", stage.name);
      stages.set(stage.name, waysOut(scope, stage));
      out.push(...preApprovable(stage, stageAt, file));
      if (stage.kind === "scope") walk(stage.scope, stageAt);
    }
  };
  walk(blueprint.root, "/blueprint");
  const list = extension(blueprint.ext)["checkpoints"];
  return [
    ...checkpoints(list, stages, file),
    ...checkStates(effective.ext, stages, file),
    ...out,
  ];
}
