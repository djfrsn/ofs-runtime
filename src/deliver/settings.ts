/**
 * `x-ofs.deliver` on a leaf stage: the runtime pushes the task's branch and opens or updates the
 * pull request when the stage's checks have passed and its work is committed (docs/delivery.md).
 * Read defensively; the loader validates the shape against `schemas/x-ofs.schema.json` first.
 */
import { z } from "zod";
import { IDENTITY_NAME } from "../identity/config.js";
import type { Json, JsonObject } from "../model/types.js";

/** Longest title the delivering stage may return (docs/delivery.md). */
export const DELIVER_TITLE_MAX = 120;

/** Longest summary: what changed and why, a short paragraph (301). */
export const DELIVER_SUMMARY_MAX = 1000;

/** Longest approach: a few short points a developer reads in a minute (301). */
export const DELIVER_APPROACH_MAX = 1500;

/** Most key functions the description lists. */
export const DELIVER_KEY_FUNCTIONS_MAX = 8;

/** Longest path and name of a key function. */
const DELIVER_PATH_MAX = 200;
const DELIVER_NAME_MAX = 120;

/** Longest one-line reason of a key function, and of a finding of the review section. */
export const DELIVER_WHY_MAX = 200;

/**
 * The outputs of a delivering stage, set by the runtime as a review stage's are: the parts of the
 * description an agent supplies, each with its limit. A stage that declares `x-ofs.deliver`
 * cannot declare `x-ofs.outputSchema` beside it (`ofs validate` refuses it). Everything else in
 * the description — the ticket line, the test plan, the review — the runtime builds itself.
 */
export const DELIVER_OUTPUT_SCHEMA: JsonObject = {
  type: "object",
  required: ["title", "summary", "approach", "keyFunctions"],
  properties: {
    title: { type: "string", minLength: 1, maxLength: DELIVER_TITLE_MAX },
    summary: { type: "string", minLength: 1, maxLength: DELIVER_SUMMARY_MAX },
    approach: { type: "string", minLength: 1, maxLength: DELIVER_APPROACH_MAX },
    keyFunctions: {
      type: "array",
      maxItems: DELIVER_KEY_FUNCTIONS_MAX,
      items: {
        type: "object",
        required: ["path", "name", "why"],
        properties: {
          path: { type: "string", minLength: 1, maxLength: DELIVER_PATH_MAX },
          name: { type: "string", minLength: 1, maxLength: DELIVER_NAME_MAX },
          why: { type: "string", minLength: 1, maxLength: DELIVER_WHY_MAX },
        },
      },
    },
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
  /** Close the description with the outcome of the factory's own review. Off by default. */
  review: boolean;
  /**
   * The identity the `gh` commands of this delivery act as (`x-ofs.deliver.as`, docs/delivery.md).
   * The factory holds the name only; this machine says where that name's token comes from
   * (`identities` in `$OFS_HOME/config.yaml`). Absent means the reserved name `default`: `gh`
   * uses its own sign-in, as it always has. `git push` is never changed by it.
   */
  as?: string;
}

const DeliverValue = z.strictObject({
  base: z.string().min(1).optional(),
  draft: z.boolean().optional(),
  review: z.boolean().optional(),
  as: z.string().regex(IDENTITY_NAME).optional(),
});

/** The delivery settings of an `x-ofs.deliver` value, or undefined when the stage delivers nothing. */
export function deliverSettings(
  value: Json | undefined,
  where: string,
): DeliverSpec | undefined {
  if (value === undefined || value === null || value === false)
    return undefined;
  if (value === true) return { draft: false, review: false };
  const parsed = DeliverValue.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `${where}: x-ofs.deliver must be true or a mapping with an optional base (the target branch), draft (true or false), review (true or false) and as (the name of an identity: letters, digits, - and _)`,
    );
  }
  const spec: DeliverSpec = {
    draft: parsed.data.draft ?? false,
    review: parsed.data.review ?? false,
  };
  if (parsed.data.base !== undefined) spec.base = parsed.data.base;
  if (parsed.data.as !== undefined) spec.as = parsed.data.as;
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
