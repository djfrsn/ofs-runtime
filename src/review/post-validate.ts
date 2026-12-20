/**
 * Factory-file rules of `x-ofs.postReview` (docs/review.md, docs/validation.md): the posting is a
 * step of a review stage, and the review it posts needs a pull request, so a delivering stage has
 * to be able to have run before it.
 */
import { diag } from "../load/codes.js";
import { pointer } from "../load/json.js";
import type {
  Diagnostic,
  EffectiveFactory,
  JsonObject,
  Scope,
} from "../model/types.js";
import { deliveryReaches } from "./post-reach.js";
import { declaresPostReview } from "./post-settings.js";
import { rawReview } from "./settings.js";

const F = "factory.yaml";

/** Whether the stage is a review stage (`x-ofs.review` set to anything but `false`). */
function reviews(ext: JsonObject): boolean {
  const value = rawReview(ext);
  return value !== undefined && value !== null && value !== false;
}

/** The posting rules of one scope and of the scopes inside it. */
function checkScope(
  root: Scope,
  scope: Scope,
  at: string,
  out: Diagnostic[],
): void {
  for (const stage of Object.values(scope.stages)) {
    const stageAt = pointer(at, "stages", stage.name);
    if (stage.kind === "scope") checkScope(root, stage.scope, stageAt, out);
    if (!declaresPostReview(stage.ext)) continue;
    const postAt = pointer(stageAt, "x-ofs", "postReview");
    if (!reviews(stage.ext)) {
      out.push(
        diag(
          "x-ofs/post-review-without-review",
          `stage ${stage.name} declares x-ofs.postReview and is not a review stage: only a review has a verdict and findings to post. Add \`x-ofs.review: true\` to the stage, or declare the posting on the review stage`,
          { file: F, pointer: postAt },
        ),
      );
      continue;
    }
    if (deliveryReaches(root, stage.name)) continue;
    out.push(
      diag(
        "x-ofs/post-review-without-delivery",
        `review stage ${stage.name} declares x-ofs.postReview, and no stage that declares x-ofs.deliver can have run before it: a review is posted on the task's pull request, so the factory has to deliver one first. Let a delivering stage open a draft pull request (x-ofs.deliver.draft: true) before this review (docs/review.md)`,
        { file: F, pointer: postAt },
      ),
    );
  }
}

/** The `x-ofs.postReview` rules of an expanded factory. */
export function checkPostReviewRules(factory: EffectiveFactory): Diagnostic[] {
  const root = factory.blueprint?.root;
  if (root === undefined) return [];
  const out: Diagnostic[] = [];
  checkScope(root, root, "/blueprint", out);
  return out;
}
