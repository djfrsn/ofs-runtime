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
 * Most characters of a review finding's description on its one line of the description's Review
 * section. A finding has no limit of its own, so a longer one is cut here and marked as cut.
 */
export const DELIVER_FINDING_MAX = 200;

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

/**
 * Which documents of the task a delivery publishes as pull request artifacts
 * (`x-ofs.deliver.artifacts`, docs/delivery.md). Three switches rather than one, because the three
 * kinds say different things to a reader and a factory that wants the spec on the pull request
 * does not always want the whole evidence sheet beside it (345). The documents can also be chosen
 * by name (D-named-documents-1). Each kind is off by default; a stage that turns none on publishes
 * nothing and makes no extra call.
 */
export interface ArtifactsSpec {
  /** The evidence sheet of the task, when the factory makes one (docs/proof.md). */
  evidence: boolean;
  /** The reviews of the task as one self-contained HTML document. */
  review: boolean;
  /**
   * The documents attached to the task, HTML as HTML and Markdown as Markdown: `true` is every
   * one, a list is those with one of its names, compared whole.
   */
  documents: boolean | readonly string[];
}

export interface DeliverSpec {
  /** A failed delivery check sends the work back to this stage for a new visit. */
  rework?: string;
  /**
   * Before the checks run, bring the task's branch up to date with the target branch: fetch it
   * and merge it in (`x-ofs.deliver.sync`, docs/delivery.md). Only beside `rework`. Off unless set.
   */
  sync?: true;
  /**
   * Entered again at the commit it delivered last, the stage makes no turn and delivers with the
   * words of that delivery (`x-ofs.deliver.reuse`, docs/delivery.md, D-land-3). Off unless set.
   */
  reuse?: true;
  /**
   * The pull request's target branch. Absent: the default branch the remote reports
   * (`refs/remotes/<remote>/HEAD`). It is never pushed.
   */
  base?: string;
  /**
   * The documents this delivery publishes on the pull request. Absent means off: no artifact is
   * published and no call is made for one.
   */
  artifacts?: ArtifactsSpec;
  /** Open the pull request as a draft. An update never changes this. */
  draft: boolean;
  /** Close the description with the outcome of the factory's own review. Off by default. */
  review: boolean;
  /**
   * Mark a pull request that is open as a draft ready for review, when the task's log holds an
   * approving review (`x-ofs.deliver.ready`, docs/delivery.md). Off by default. It is how the
   * second delivery of a factory that opens a draft, has it reviewed and posts that review
   * publishes the pull request once the review approved (decision 355).
   */
  ready: boolean;
  /**
   * The identity the `gh` commands of this delivery act as (`x-ofs.deliver.as`, docs/delivery.md).
   * The factory holds the name only; this machine says where that name's token comes from
   * (`identities` in `$OFS_HOME/config.yaml`). Absent means the reserved name `default`: `gh`
   * uses its own sign-in, as it always has. `git push` is never changed by it.
   */
  as?: string;
  /**
   * The tag of the description's last line. It is the factory's setting (`x-ofs.taskTag`), which
   * `stageSettings` adds; absent, the line has the default tag (`tracker.ts`).
   */
  taskTag?: string;
}

/** Names of documents, each once, as `schemas/x-ofs.schema.json` has it. */
const DocumentNames = z
  .array(z.string())
  .refine((names) => new Set(names).size === names.length);

const ArtifactsValue = z.union([
  z.boolean(),
  z.strictObject({
    evidence: z.boolean().optional(),
    review: z.boolean().optional(),
    documents: z.union([z.boolean(), DocumentNames]).optional(),
  }),
]);

const DeliverValue = z.strictObject({
  rework: z.string().min(1).optional(),
  sync: z.boolean().optional(),
  reuse: z.boolean().optional(),
  base: z.string().min(1).optional(),
  draft: z.boolean().optional(),
  review: z.boolean().optional(),
  ready: z.boolean().optional(),
  as: z.string().regex(IDENTITY_NAME).optional(),
  artifacts: ArtifactsValue.optional(),
});

/**
 * The kinds of `x-ofs.deliver.artifacts`: `true` is every kind, a mapping is the kinds it sets to
 * true (for the documents also a list of names), and anything that turns nothing on, an empty list
 * included, is the same as off.
 */
function artifactSettings(
  value: z.output<typeof ArtifactsValue> | undefined,
): ArtifactsSpec | undefined {
  if (value === undefined || value === false) return undefined;
  if (value === true) return { evidence: true, review: true, documents: true };
  const documents = value.documents ?? false;
  const spec: ArtifactsSpec = {
    evidence: value.evidence ?? false,
    review: value.review ?? false,
    documents:
      Array.isArray(documents) && documents.length === 0 ? false : documents,
  };
  return spec.evidence || spec.review || spec.documents ? spec : undefined;
}

/** The delivery settings of an `x-ofs.deliver` value, or undefined when the stage delivers nothing. */
export function deliverSettings(
  value: Json | undefined,
  where: string,
): DeliverSpec | undefined {
  if (value === undefined || value === null || value === false)
    return undefined;
  if (value === true) return { draft: false, review: false, ready: false };
  const parsed = DeliverValue.safeParse(value);
  if (!parsed.success) {
    throw new Error(
      `${where}: x-ofs.deliver must be true or a mapping with an optional rework (a stage name), sync (true or false), reuse (true or false), base (the target branch), draft (true or false), review (true or false), ready (true or false), as (the name of an identity: letters, digits, - and _) and artifacts (true, or a mapping of evidence, review and documents, where documents may also be a list of document names, each once)`,
    );
  }
  const spec: DeliverSpec = {
    draft: parsed.data.draft ?? false,
    review: parsed.data.review ?? false,
    ready: parsed.data.ready ?? false,
  };
  if (parsed.data.rework !== undefined) spec.rework = parsed.data.rework;
  if (parsed.data.sync === true) spec.sync = true;
  if (parsed.data.reuse === true) spec.reuse = true;
  if (parsed.data.base !== undefined) spec.base = parsed.data.base;
  if (parsed.data.as !== undefined) spec.as = parsed.data.as;
  const artifacts = artifactSettings(parsed.data.artifacts);
  if (artifacts !== undefined) spec.artifacts = artifacts;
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
