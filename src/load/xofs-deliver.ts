/**
 * Checks of `x-ofs.deliver`, the delivery step of a leaf stage: what it cannot be combined with,
 * and that the task's workspace holds exactly one repository (docs/delivery.md,
 * docs/validation.md).
 */
import type {
  Diagnostic,
  EffectiveFactory,
  JsonObject,
  Scope,
} from "../model/types.js";
import { diag, type Code } from "./codes.js";
import { isObject, pointer } from "./json.js";

const KEY = "x-ofs";

/** A setting of `x-ofs` that a delivering stage cannot carry, with the code that refuses it. */
const REFUSED: ReadonlyArray<readonly [string, Code, string]> = [
  [
    "run",
    "x-ofs/deliver-with-run",
    "a command stage runs no agent turn, and the title and the summary of the pull request are a turn's outputs",
  ],
  [
    "review",
    "x-ofs/deliver-with-review",
    "both set the stage's outputs, and a review stage may not change the files it would deliver; let the review stage's edge lead to a delivering stage of its own",
  ],
  [
    "outputSchema",
    "x-ofs/deliver-with-output-schema",
    "the runtime sets the outputs of a delivering stage (a title and a summary), as it does for a review stage",
  ],
];

/**
 * `x-ofs.deliver` on one raw stage object: it is a leaf stage and carries none of the settings
 * that decide the same thing. `stagePointer` points at the stage.
 */
export function checkStageDeliver(
  stage: JsonObject,
  file: string,
  stagePointer: string,
): Diagnostic[] {
  const x = isObject(stage[KEY]) ? stage[KEY] : {};
  if (x["deliver"] === undefined || x["deliver"] === null) return [];
  const at = pointer(stagePointer, KEY, "deliver");
  const out: Diagnostic[] = [];
  if (isObject(stage["stages"])) {
    out.push(
      diag(
        "x-ofs/deliver-on-scope-stage",
        "x-ofs.deliver on a stage that holds nested stages: only a leaf stage does work of its own; declare the delivery on a stage inside the scope",
        { file, pointer: at },
      ),
    );
  }
  for (const [key, code, why] of REFUSED) {
    if (x[key] === undefined) continue;
    out.push(
      diag(code, `x-ofs.deliver cannot be combined with x-ofs.${key}: ${why}`, {
        file,
        pointer: pointer(stagePointer, KEY, key),
      }),
    );
  }
  return out;
}

/** Whether `x-ofs.deliver` is set on the stage's extension fields. */
function declaresDeliver(ext: JsonObject): boolean {
  const x = ext[KEY];
  if (!isObject(x)) return false;
  return x["deliver"] !== undefined && x["deliver"] !== null;
}

/** The first stage of the expanded blueprint that declares a delivery, with its pointer. */
function deliveringStage(
  scope: Scope,
  at: string,
): { name: string; pointer: string } | undefined {
  for (const stage of Object.values(scope.stages)) {
    const stageAt = pointer(at, "stages", stage.name);
    if (declaresDeliver(stage.ext))
      return { name: stage.name, pointer: pointer(stageAt, KEY, "deliver") };
    if (stage.kind === "scope") {
      const found = deliveringStage(stage.scope, stageAt);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/**
 * On the expanded graph: a factory that delivers drives one repository. A task of a factory with
 * several repositories works in a folder with the worktrees side by side, and which of them the
 * pull request belongs to is not decided; a later patch of 0.2.4 builds stacked pull requests
 * across repositories.
 */
export function checkDeliverRepositories(
  effective: EffectiveFactory,
  file = "factory.yaml",
): Diagnostic[] {
  if (!effective.blueprint) return [];
  const repositories = effective.repositories.filter((r) => !r.deferred);
  if (repositories.length <= 1) return [];
  const found = deliveringStage(effective.blueprint.root, "/blueprint");
  if (found === undefined) return [];
  return [
    diag(
      "x-ofs/deliver-several-repositories",
      `stage ${JSON.stringify(found.name)} declares x-ofs.deliver, and the factory drives ${repositories.length} repositories: this patch delivers one repository per task, and a later patch of 0.2.4 delivers a change that spans several (stacked pull requests). Declare one repository, or drop the delivery`,
      { file, pointer: found.pointer },
    ),
  ];
}
