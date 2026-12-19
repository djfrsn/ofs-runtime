/**
 * `x-ofs.review` on a stage: the stage is a review stage (docs/review.md). Read defensively; the
 * loader validates the shape against `schemas/x-ofs.schema.json` first.
 */
import type { Json, JsonObject } from "../model/types.js";

/** Most bytes of diff put in a review prompt, unless the stage says otherwise. */
export const DEFAULT_MAX_DIFF_BYTES = 60_000;

export interface ReviewSettings {
  /** Worker id whose change is reviewed. Default: found from the log (docs/review.md, "The author"). */
  author?: string;
  maxDiffBytes: number;
}

function isObject(v: Json | undefined): v is JsonObject {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** The review settings of a stage's `x-ofs.review`, or undefined when the stage is not a review stage. */
export function reviewSettings(
  value: Json | undefined,
  where: string,
): ReviewSettings | undefined {
  if (value === undefined || value === null || value === false)
    return undefined;
  if (value === true) return { maxDiffBytes: DEFAULT_MAX_DIFF_BYTES };
  if (!isObject(value))
    throw new Error(`${where}: x-ofs.review must be true or a mapping`);
  const settings: ReviewSettings = { maxDiffBytes: DEFAULT_MAX_DIFF_BYTES };
  if (typeof value["author"] === "string" && value["author"] !== "")
    settings.author = value["author"];
  if (value["maxDiffBytes"] !== undefined) {
    const n = value["maxDiffBytes"];
    if (typeof n !== "number" || !Number.isInteger(n) || n < 1)
      throw new Error(
        `${where}: x-ofs.review.maxDiffBytes must be an integer >= 1`,
      );
    settings.maxDiffBytes = n;
  }
  return settings;
}

/** The raw `x-ofs.review` value of a stage's extension fields. */
export function rawReview(ext: JsonObject): Json | undefined {
  const x = ext["x-ofs"];
  return isObject(x) ? x["review"] : undefined;
}
