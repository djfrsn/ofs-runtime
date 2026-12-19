/**
 * `x-ofs.deliver` on a leaf stage: the runtime pushes the task's branch and opens or updates the
 * pull request when the stage's checks have passed and its work is committed (docs/delivery.md).
 * Read defensively; the loader validates the shape against `schemas/x-ofs.schema.json` first.
 */
import { z } from "zod";
import type { Json, JsonObject } from "../model/types.js";

/** Longest title the delivering stage may return (docs/delivery.md). */
export const DELIVER_TITLE_MAX = 120;

/** Longest summary it may return; the body of the pull request is built from it. */
export const DELIVER_SUMMARY_MAX = 4000;

/**
 * The outputs of a delivering stage, set by the runtime as a review stage's are: the title and
 * the summary the description is built from, each with its limit. A stage that declares
 * `x-ofs.deliver` cannot declare `x-ofs.outputSchema` beside it (`ofs validate` refuses it).
 */
export const DELIVER_OUTPUT_SCHEMA: JsonObject = {
  type: "object",
  required: ["title", "summary"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: DELIVER_TITLE_MAX },
    summary: { type: "string", minLength: 1, maxLength: DELIVER_SUMMARY_MAX },
  },
};

export interface DeliverSpec {
  /**
   * The pull request's target branch. Absent: the default branch the remote reports
   * (`refs/remotes/<remote>/HEAD`). It is never pushed.
   */
  base?: string;
  /** Open the pull request as a draft. An update never changes this. */
  draft: boolean;
}

const DeliverValue = z.strictObject({
  base: z.string().min(1).optional(),
  draft: z.boolean().optional(),
});

/** The delivery settings of an `x-ofs.deliver` value, or undefined when the stage delivers nothing. */
export function deliverSettings(
  value: Json | undefined,
  where: string,
): DeliverSpec | undefined {
  if (value === undefined || value === null || value === false)
    return undefined;
  if (value === true) return { draft: false };
  const parsed = DeliverValue.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `${where}: x-ofs.deliver must be true or a mapping with an optional base (the target branch) and draft (true or false)`,
    );
  }
  const spec: DeliverSpec = { draft: parsed.data.draft ?? false };
  if (parsed.data.base !== undefined) spec.base = parsed.data.base;
  return spec;
}

const Mapping = z.record(z.string(), z.unknown());

/** Whether the value is a YAML mapping. Its values are `Json` already, as every `ext` is. */
function isMapping(value: Json | undefined): value is JsonObject {
  return Mapping.safeParse(value).success;
}

/** The raw `x-ofs.deliver` value of a stage's extension fields. */
export function rawDeliver(ext: JsonObject): Json | undefined {
  const x = ext["x-ofs"];
  return isMapping(x) ? x["deliver"] : undefined;
}
