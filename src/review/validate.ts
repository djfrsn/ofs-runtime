/**
 * Factory-file rules of the review policy, checked on the expanded factory (so shared workers
 * and imported stages are covered). Machine-dependent rules (is the role mapped?) are in
 * `machine.ts`. The risk rules' shape is checked by `schemas/x-ofs.schema.json`.
 */
import { diag } from "../load/codes.js";
import { isObject, pointer } from "../load/json.js";
import type {
  Diagnostic,
  EffectiveFactory,
  EffectiveWorker,
  Scope,
} from "../model/types.js";
import { checkPostReviewRules } from "./post-validate.js";
import {
  OLD_IMPLEMENTER,
  ROLE_NAME,
  roleToWrite,
  workerRole,
} from "./roles.js";
import { rawReview } from "./settings.js";

const F = "factory.yaml";

function workerLocation(
  worker: EffectiveWorker,
  at: string,
): { file?: string; pointer?: string } {
  return worker.local
    ? { file: `workers/${worker.id}/worker.md`, pointer: at }
    : {};
}

function checkWorker(worker: EffectiveWorker): Diagnostic[] {
  const out: Diagnostic[] = [];
  // `x-ofs` itself (its shape, and `x-ofs.finally` misplaced) is checked earlier, on every local
  // worker document, by `checkWorkerXOfs` (`src/load/xofs.ts`). Only the role checks, which need
  // the expanded factory (`x-role` against `x-ofs.role`), live here.
  const x = worker.ext["x-ofs"];
  const direct = worker.ext["x-role"];
  if (
    direct !== undefined &&
    (typeof direct !== "string" || !ROLE_NAME.test(direct))
  ) {
    out.push(
      diag(
        "x-ofs/invalid-role",
        `x-role must be a role name (letters, digits, - and _), got ${JSON.stringify(direct)}`,
        workerLocation(worker, "/x-role"),
      ),
    );
  }
  const nested = isObject(x) ? x["role"] : undefined;
  if (
    typeof direct === "string" &&
    typeof nested === "string" &&
    direct !== nested
  ) {
    out.push(
      diag(
        "x-ofs/invalid-role",
        `x-role is ${JSON.stringify(direct)} but x-ofs.role is ${JSON.stringify(nested)}; declare the role once`,
        workerLocation(worker, "/x-ofs/role"),
      ),
    );
  }
  return out.length > 0 ? out : checkOldRole(worker);
}

/** A role under an old spelling, which works for one version: `x-ofs.role`, or the name `worker`. */
function checkOldRole(worker: EffectiveWorker): Diagnostic[] {
  const role = workerRole(worker);
  if (role === undefined) return [];
  const x = worker.ext["x-ofs"];
  const nested = isObject(x) && x["role"] !== undefined;
  if (!nested && role !== OLD_IMPLEMENTER) return [];
  const [old, at] = nested
    ? ["x-ofs.role", "/x-ofs/role"]
    : [`x-role: ${role}`, "/x-role"];
  return [
    diag(
      "x-ofs/old-role",
      `\`${old}\` of worker ${worker.id} is an old spelling, gone in the next version; write only \`x-role: ${roleToWrite(role)}\``,
      workerLocation(worker, at),
    ),
  ];
}

function checkStages(
  factory: EffectiveFactory,
  scope: Scope,
  at: string,
  out: Diagnostic[],
): void {
  for (const stage of Object.values(scope.stages)) {
    const stageAt = pointer(at, "stages", stage.name);
    const review = rawReview(stage.ext);
    if (review !== undefined && review !== null && review !== false) {
      const reviewAt = pointer(stageAt, "x-ofs", "review");
      if (stage.kind === "scope") {
        out.push(
          diag(
            "x-ofs/invalid-review",
            `stage ${stage.name} is a nested scope; only a leaf stage can be a review stage`,
            { file: F, pointer: reviewAt },
          ),
        );
      }
      const x = stage.ext["x-ofs"];
      if (isObject(x) && x["outputSchema"] !== undefined) {
        out.push(
          diag(
            "x-ofs/invalid-review",
            `review stage ${stage.name} declares x-ofs.outputSchema; a review stage's outputs follow the fixed review result schema (docs/review.md)`,
            { file: F, pointer: pointer(stageAt, "x-ofs", "outputSchema") },
          ),
        );
      }
      if (
        isObject(review) &&
        typeof review["author"] === "string" &&
        !(review["author"] in factory.workers)
      ) {
        out.push(
          diag(
            "x-ofs/invalid-review",
            `x-ofs.review.author ${JSON.stringify(review["author"])} is not a worker of the factory`,
            { file: F, pointer: pointer(reviewAt, "author") },
          ),
        );
      }
      const worker = factory.workers[stage.worker];
      if (worker && workerRole(worker) === undefined) {
        out.push(
          diag(
            "x-ofs/review-without-role",
            `review stage ${stage.name} is staffed by worker ${worker.id}, which declares no role; add \`x-role: reviewer\` to its frontmatter and map the role in the machine config`,
            { file: F, pointer: pointer(stageAt, "worker") },
          ),
        );
      }
    }
    if (stage.kind === "scope") checkStages(factory, stage.scope, stageAt, out);
  }
}

/**
 * Roles on some workers but not on all: the workers without one keep the adapter and model the
 * factory files give them (`workerDefaults`, or their own `model`/`harness`), whatever a machine
 * maps the roles to. That is allowed, so it is a warning; it names those workers and what they
 * run on, because a factory meant to run on any provider must give every worker a role.
 */
function checkPartialRoles(factory: EffectiveFactory): Diagnostic[] {
  const workers = Object.values(factory.workers).toSorted((a, b) =>
    a.id < b.id ? -1 : a.id > b.id ? 1 : 0,
  );
  const withRole = workers.filter((w) => workerRole(w) !== undefined);
  const without = workers.filter((w) => workerRole(w) === undefined);
  if (withRole.length === 0 || without.length === 0) return [];
  const runs = without
    .map((w) => `${w.id} on ${w.harness.type}/${w.harness.model}`)
    .join(", ");
  const roles = withRole.map((w) => `${w.id} (${workerRole(w)})`).join(", ");
  return [
    diag(
      "roles/partial",
      `${without.length} of ${workers.length} workers declare no role (x-role) and run on the adapter and model the factory files give them, not on a role mapping of this machine: ${runs}. With a role: ${roles}. Give the others a role too to choose their model per machine, or keep the mix on purpose (docs/review.md).`,
      { file: F, pointer: "/workerDefaults" },
    ),
  ];
}

/** The review rules of an expanded factory. */
export function checkReviewRules(factory: EffectiveFactory): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const worker of Object.values(factory.workers))
    out.push(...checkWorker(worker));
  out.push(...checkPartialRoles(factory));
  if (factory.blueprint)
    checkStages(factory, factory.blueprint.root, "/blueprint", out);
  out.push(...checkPostReviewRules(factory));
  return out;
}
