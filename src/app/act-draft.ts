/**
 * What the page and its server say to each other about a factory file drafted on the page
 * (`POST /api/act/draft/check` and `POST /api/act/draft/publish`; docs/ui.md,
 * "A factory file drafted on the page"). A draft is fields, never a path and never the text of a
 * file: the file is built
 * from them by `scorerFile`, here, so the page previews exactly what the server would write, at
 * the one path the factory format gives a scorer. This module imports zod alone.
 */
import { z } from "zod";

export const DRAFT_CHECK_PATH = "/api/act/draft/check";
export const DRAFT_PUBLISH_PATH = "/api/act/draft/publish";

/** A folder name under `scorers/`: lower case, digits and hyphens. */
const SLUG = /^[a-z0-9][a-z0-9-]{0,62}$/;

/** Names the page's own addresses take under `/scorers/`, which no drafted scorer may have. */
const RESERVED_SLUGS: readonly string[] = ["new"];

const line = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .regex(/^[^\r\n]*$/, "one line");

const slug = z
  .string()
  .regex(SLUG, "Lower-case letters, digits and hyphens, at most 63.")
  .refine(
    (value) => !RESERVED_SLUGS.includes(value),
    "This name is the address of this form. Choose another.",
  );

/** What is wrong with a scorer's name, in a sentence; nothing when it can be one. */
export function slugError(name: string): string | undefined {
  const parsed = slug.safeParse(name);
  return parsed.success ? undefined : parsed.error.issues[0]?.message;
}

const DraftLabel = z.strictObject({
  value: line(64),
  score: z.number().min(0).max(1),
  description: line(300).optional(),
});

/** A new scorer, as its form has it. */
export const ScorerDraft = z.strictObject({
  slug,
  name: line(120),
  description: line(300).optional(),
  /** What it grades: the rubric, the Markdown body of the file. */
  rubric: z.string().trim().min(1).max(20_000),
  labels: z.array(DraftLabel).min(2).max(12),
  passingScore: z.number().min(0).max(1),
  /** Percent of the tasks it scores. */
  samplingRate: z.number().min(0).max(100),
  /** The stages whose work it grades; the whole task without any. */
  stages: z.array(line(128)).max(32),
  /** The judge's model; the factory's `scorerDefaults.model` without it. */
  model: line(128).optional(),
});
export type ScorerDraft = z.infer<typeof ScorerDraft>;

export const DraftBody = z.strictObject({
  factory: line(200),
  scorer: ScorerDraft,
});
export type DraftBody = z.infer<typeof DraftBody>;

/** A scalar as YAML takes it in double quotes, which is how JSON writes a string. */
const quoted = (text: string) => JSON.stringify(text);

/** The file of a drafted scorer: its path in the factory and its text. */
export function scorerFile(draft: ScorerDraft) {
  const lines = ["---", `name: ${quoted(draft.name)}`];
  if (draft.description !== undefined)
    lines.push(`description: ${quoted(draft.description)}`);
  if (draft.stages.length > 0) {
    lines.push("stages:");
    for (const stage of draft.stages) lines.push(`  - ${quoted(stage)}`);
  }
  lines.push("labels:");
  for (const label of draft.labels) {
    lines.push(
      `  - value: ${quoted(label.value)}`,
      `    score: ${label.score}`,
    );
    if (label.description !== undefined)
      lines.push(`    description: ${quoted(label.description)}`);
  }
  lines.push(
    `passingScore: ${draft.passingScore}`,
    `samplingRate: ${draft.samplingRate}`,
  );
  if (draft.model !== undefined) lines.push(`model: ${quoted(draft.model)}`);
  lines.push("---", draft.rubric.replace(/\r\n/g, "\n").trim(), "");
  return {
    path: `scorers/${draft.slug}/scorer.md`,
    text: lines.join("\n"),
  };
}

const Diagnostic = z.object({
  severity: z.string(),
  code: z.string(),
  message: z.string(),
  file: z.string().optional(),
  pointer: z.string().optional(),
  /** The factory had it before the draft: it is not the draft's. */
  before: z.boolean(),
});

/** What validating the factory with the draft found. */
export const DraftChecked = z.object({
  /** The file's path in the factory. */
  path: z.string(),
  /** The factory already has a file there: a draft only adds one. */
  exists: z.boolean(),
  /** The factory with the file has no error, and no file is in its place: it can be published. */
  valid: z.boolean(),
  diagnostics: z.array(Diagnostic),
});
export type DraftChecked = z.infer<typeof DraftChecked>;

/** What publishing did. Nothing of it names a folder of this machine. */
export const DraftPublished = z.object({
  path: z.string(),
  /** The branch the runtime made, which holds one commit: the file. */
  branch: z.string(),
  commit: z.string(),
  /** The branch it was made from, and a pull request would go to. */
  base: z.string(),
  /** Whether the branch is on the remote. */
  pushed: z.boolean(),
  /** The pull request, when one was opened. */
  pullRequest: z.string().optional(),
  /** What was not done and why, with what a person does next. */
  note: z.string().optional(),
});
export type DraftPublished = z.infer<typeof DraftPublished>;
