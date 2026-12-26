/**
 * Checks of `x-ofs.deliver`, the delivery step of a leaf stage: what it cannot be combined with,
 * and that the task's workspace holds exactly one repository (docs/delivery.md,
 * docs/validation.md).
 */
import {
  isTaskTag,
  TASK_TAG_RULE,
  trackerUrlProblem,
} from "../deliver/tracker.js";
import type {
  Diagnostic,
  EffectiveFactory,
  Json,
  JsonObject,
  Scope,
} from "../model/types.js";
import { diag, type Code } from "./codes.js";
import { isObject, isString, pointer } from "./json.js";

const KEY = "x-ofs";

/** A setting of `x-ofs` that a delivering stage cannot carry, with the code that refuses it. */
const REFUSED: ReadonlyArray<readonly [string, Code, string]> = [
  [
    "run",
    "x-ofs/deliver-with-run",
    "a command stage runs no agent turn, and the words of the pull request's description are a turn's outputs",
  ],
  [
    "review",
    "x-ofs/deliver-with-review",
    "both set the stage's outputs, and a review stage may not change the files it would deliver; let the review stage's edge lead to a delivering stage of its own",
  ],
  [
    "outputSchema",
    "x-ofs/deliver-with-output-schema",
    "the runtime sets the outputs of a delivering stage (the title, the summary, the approach and the key functions), as it does for a review stage",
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

/**
 * The factory's `x-ofs.tracker`: its address must be able to hold a ticket key, because a key of
 * a task is put into it and the pull request's description links it. The schema has checked that
 * it is a mapping with a name and a url.
 */
export function checkFactoryTracker(
  value: Json,
  file: string,
  at: string,
): Diagnostic[] {
  const tracker = isObject(value) ? value["tracker"] : undefined;
  const url = isObject(tracker) ? tracker["url"] : undefined;
  if (!isString(url)) return [];
  const problem = trackerUrlProblem(url);
  if (problem === undefined) return [];
  return [
    diag(
      "x-ofs/invalid-tracker",
      `x-ofs.tracker.url cannot hold a ticket key: ${problem}. Write the address of a key with {key} where the key goes, for example https://example.atlassian.net/browse/{key}`,
      { file, pointer: pointer(at, "tracker", "url") },
    ),
  ];
}

/**
 * The factory's `x-ofs.taskTag`. The schema leaves its value to this check, so that every mistake,
 * a value that is no text among them, has the one diagnostic that says what a tag may hold.
 */
export function checkFactoryTaskTag(
  value: Json,
  file: string,
  at: string,
): Diagnostic[] {
  const tag = isObject(value) ? value["taskTag"] : undefined;
  if (tag === undefined || isTaskTag(tag)) return [];
  return [
    diag(
      "x-ofs/invalid-task-tag",
      `x-ofs.taskTag is ${JSON.stringify(tag)}: ${TASK_TAG_RULE}. The runtime writes it with a colon and the task's id as the last line of a pull request's description, for example ofs-task: t-k3m9qa`,
      { file, pointer: pointer(at, "taskTag") },
    ),
  ];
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
function checkDeliverRepositories(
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

/** A repair must go through an ordinary worker and the factory's normal edges again. */
function checkDeliveryRework(scope: Scope, at = "/blueprint"): Diagnostic[] {
  const errors: Diagnostic[] = [];
  for (const stage of Object.values(scope.stages)) {
    const here = pointer(at, "stages", stage.name);
    if (stage.kind === "scope")
      errors.push(...checkDeliveryRework(stage.scope, here));
    const settings = stage.ext[KEY];
    if (!isObject(settings)) continue;
    const delivery = settings["deliver"];
    if (
      isObject(delivery) &&
      delivery["sync"] === true &&
      !isString(delivery["rework"])
    )
      errors.push(syncWithoutRework(stage.name, here));
    if (!isObject(delivery) || !isString(delivery["rework"])) continue;
    const checks = settings["checks"];
    const name = delivery["rework"];
    if (
      // A sync sends its conflicts there, so it is something to send back without a check.
      (delivery["sync"] !== true &&
        (!Array.isArray(checks) || checks.length === 0)) ||
      name === stage.name ||
      !writable(scope, name)
    ) {
      errors.push(
        diag(
          "x-ofs/deliver-rework",
          `stage ${stage.name}: x-ofs.deliver.rework needs checks or \`sync\`, and a writable sibling agent stage, got ${JSON.stringify(name)}`,
          {
            file: "factory.yaml",
            pointer: pointer(here, KEY, "deliver", "rework"),
          },
        ),
      );
    }
  }
  return errors;
}

/** A sync's conflict goes back through rework, so a stage that syncs names where to. */
function syncWithoutRework(stage: string, here: string): Diagnostic {
  return diag(
    "x-ofs/deliver-sync",
    `stage ${stage}: x-ofs.deliver.sync needs x-ofs.deliver.rework, the stage a conflict of the merge goes back to`,
    { file: "factory.yaml", pointer: pointer(here, KEY, "deliver", "sync") },
  );
}

function writable(scope: Scope, name: string): boolean {
  const stage = scope.stages[name];
  if (stage?.kind !== "leaf") return false;
  const x = stage.ext[KEY];
  return (
    !isObject(x) || !(x["run"] || x["review"] || x["deliver"] || x["readOnly"])
  );
}

export function checkDelivery(effective: EffectiveFactory): Diagnostic[] {
  if (!effective.blueprint) return [];
  return [
    ...checkDeliverRepositories(effective),
    ...checkDeliveryRework(effective.blueprint.root),
  ];
}
