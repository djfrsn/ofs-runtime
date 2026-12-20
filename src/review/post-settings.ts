/**
 * `x-ofs.postReview` on a review stage: the runtime posts each review of that stage on the task's
 * pull request as a GitHub review (docs/review.md). Off by default, so a factory that declares
 * nothing posts nothing and makes no extra call.
 *
 * It is a sibling of `x-ofs.review` and not a key inside it, because it is a step the runtime runs
 * after the stage, like `x-ofs.deliver`: it is spelled like one and carries `as` in the same place
 * (decision 354). Read defensively; the loader validates the shape against
 * `schemas/x-ofs.schema.json` first.
 */
import { z } from "zod";
import { IDENTITY_NAME } from "../identity/config.js";
import type { Json, JsonObject } from "../model/types.js";

export interface PostReviewSpec {
  /**
   * The identity the one `gh` command of the posting acts as (`x-ofs.postReview.as`). The factory
   * holds the name only; this machine says where that name's token comes from (`identities` in
   * `$OFS_HOME/config.yaml`). Absent means the reserved name `default`: this machine's own `gh`
   * sign-in.
   */
  as?: string;
}

const PostReviewValue = z.strictObject({
  as: z.string().regex(IDENTITY_NAME).optional(),
});

/** The posting settings of an `x-ofs.postReview` value, or undefined when the stage posts nothing. */
export function postReviewSettings(
  value: Json | undefined,
  where: string,
): PostReviewSpec | undefined {
  if (value === undefined || value === null || value === false)
    return undefined;
  if (value === true) return {};
  const parsed = PostReviewValue.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `${where}: x-ofs.postReview must be true or a mapping with an optional as (the name of an identity: letters, digits, - and _)`,
    );
  }
  return parsed.data.as === undefined ? {} : { as: parsed.data.as };
}

const Mapping = z.record(z.string(), z.unknown());

/** Whether the value is a YAML mapping. Its values are `Json` already, as every `ext` is. */
function isMapping(value: Json | undefined): value is JsonObject {
  return Mapping.safeParse(value).success;
}

/** The raw `x-ofs.postReview` value of a stage's extension fields. */
export function rawPostReview(ext: JsonObject): Json | undefined {
  const x = ext["x-ofs"];
  return isMapping(x) ? x["postReview"] : undefined;
}

/** Whether a stage declares a posting (a malformed value is `ofs validate`'s to report). */
export function declaresPostReview(ext: JsonObject): boolean {
  const value = rawPostReview(ext);
  return value !== undefined && value !== null && value !== false;
}
