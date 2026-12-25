/**
 * A new scorer as its form has it: what the person typed, the draft that is sent, the file it
 * builds, and where the draft is kept (docs/ui.md, "A factory file drafted on the page"). The draft
 * lives in this browser alone until it is published: the form's fields in the browser's storage,
 * by factory. Nothing of it is on the server, and no checkout is touched by writing it.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import {
  DRAFT_CHECK_PATH,
  DRAFT_PUBLISH_PATH,
  DraftChecked,
  DraftPublished,
  ScorerDraft,
  scorerFile,
  slugError,
} from "../../../../src/app/act-draft.ts";
import { type Acting, sendAct } from "../../data/acts.ts";
import type { Ask } from "../../data/reads.ts";
import type { OpenStorage } from "../../theme/mode.ts";

export type CheckedData = z.infer<typeof DraftChecked>;
export type PublishedData = z.infer<typeof DraftPublished>;

const FormLabel = z.object({
  /** What keeps a row the same row while its name is typed. */
  id: z.string(),
  value: z.string(),
  score: z.string(),
});

/** The fields, as typed: a number that is half typed is still text. */
const Form = z.object({
  slug: z.string(),
  description: z.string(),
  rubric: z.string(),
  labels: z.array(FormLabel),
  passingScore: z.string(),
  samplingRate: z.string(),
  stages: z.array(z.string()),
  model: z.string(),
});
export type FormData = z.infer<typeof Form>;

/** The form as it opens: two labels, one that passes and one that fails, and every task scored. */
export const BLANK: FormData = {
  slug: "",
  description: "",
  rubric: "",
  labels: [
    { id: "a", value: "pass", score: "1" },
    { id: "b", value: "fail", score: "0" },
  ],
  passingScore: "0.8",
  samplingRate: "100",
  stages: [],
  model: "",
};

/** The shares of the tasks a scorer may be given, in percent. */
export const RATES = [
  { value: "10", label: "10%" },
  { value: "25", label: "25%" },
  { value: "50", label: "50%" },
  { value: "100", label: "Every task" },
] as const;

const numberOf = (text: string) =>
  text.trim() === "" ? Number.NaN : Number(text);

const optional = (text: string) =>
  text.trim() === "" ? {} : { text: text.trim() };

/** The draft the form comes to, whether or not it can be sent yet. */
function typed(form: FormData) {
  const description = optional(form.description).text;
  const model = optional(form.model).text;
  return {
    slug: form.slug.trim(),
    // A new scorer is named as its folder is; its file takes another name later.
    name: form.slug.trim(),
    ...(description !== undefined && { description }),
    rubric: form.rubric,
    labels: form.labels.map(({ value, score }) => ({
      value: value.trim(),
      score: numberOf(score),
    })),
    passingScore: numberOf(form.passingScore),
    samplingRate: numberOf(form.samplingRate),
    stages: form.stages,
    ...(model !== undefined && { model }),
  };
}

/** What is wrong with a field, in the form's words; a field that is right has no entry. */
export type FieldErrors = Readonly<Record<string, string>>;

const scoreError = (score: number) =>
  Number.isNaN(score) || score < 0 || score > 1
    ? "A number from 0 to 1."
    : undefined;

/** What the form says is wrong before the server is asked: the shape of each field. */
export function errorsOf(form: FormData) {
  const draft = typed(form);
  const errors: Record<string, string> = {};
  if (draft.slug === "") errors["slug"] = "A scorer needs a name.";
  else {
    // The rule is the server's own.
    const wrong = slugError(draft.slug);
    if (wrong !== undefined) errors["slug"] = wrong;
  }
  if (draft.rubric.trim() === "")
    errors["rubric"] = "Say what passes and what fails.";
  draft.labels.forEach((label, at) => {
    const id = form.labels[at]?.id ?? "";
    if (label.value === "") errors[`label-${id}`] = "A label needs a name.";
    else if (draft.labels.findIndex((one) => one.value === label.value) < at)
      errors[`label-${id}`] = "Two labels have this name.";
    const score = scoreError(label.score);
    if (score !== undefined) errors[`score-${id}`] = score;
  });
  const passing = scoreError(draft.passingScore);
  if (passing !== undefined) errors["passingScore"] = passing;
  return errors;
}

/** The draft to send, or nothing while a field is wrong. */
export function draftOf(form: FormData): ScorerDraft | undefined {
  if (Object.keys(errorsOf(form)).length > 0) return undefined;
  const parsed = ScorerDraft.safeParse(typed(form));
  return parsed.success ? parsed.data : undefined;
}

const orZero = (value: number) => (Number.isNaN(value) ? 0 : value);

/** The file the form would write, as far as it is filled in: a number not typed yet reads 0. */
export function previewOf(form: FormData) {
  const draft = typed(form);
  return scorerFile({
    ...draft,
    slug: draft.slug === "" ? "<name>" : draft.slug,
    name: draft.name === "" ? "<name>" : draft.name,
    rubric: draft.rubric.trim() === "" ? "<what it grades>" : draft.rubric,
    labels: draft.labels.map((label) => ({
      ...label,
      score: orZero(label.score),
    })),
    passingScore: orZero(draft.passingScore),
    samplingRate: orZero(draft.samplingRate),
  });
}

/** Where the browser keeps the draft of a factory. */
export const keyOf = (factory: string) => `ofs-app-draft-scorer:${factory}`;

/** The draft this browser keeps for the factory; the blank form when it keeps none. */
export function keptDraft(open: OpenStorage, factory: string): FormData {
  try {
    const kept = open().getItem(keyOf(factory));
    if (kept === null) return BLANK;
    const parsed = Form.safeParse(JSON.parse(kept));
    return parsed.success ? parsed.data : BLANK;
  } catch {
    return BLANK;
  }
}

/** Keeps the draft, where the browser keeps anything. */
export function keepDraft(
  open: OpenStorage,
  factory: string,
  form: FormData,
): void {
  try {
    open().setItem(keyOf(factory), JSON.stringify(form));
  } catch {
    // The draft holds until the page is closed.
  }
}

const Stages = z.object({
  blueprint: z
    .object({ stages: z.array(z.object({ name: z.string() })) })
    .optional(),
});

/** The names of the blueprint's stages, in its order; none when the factory's files do not load. */
export const stagesQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["draft-stages", factory],
    queryFn: async () => {
      const path = stagesPath(factory);
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      const map = Stages.parse(await reply.json());
      return map.blueprint?.stages.map((stage) => stage.name) ?? [];
    },
  });

export const stagesPath = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}`;

/** Asks the runtime to validate the factory with the draft. Nothing is written anywhere. */
export const sendCheck = (
  acting: Acting,
  factory: string,
  scorer: ScorerDraft,
) =>
  sendAct(acting, {
    path: DRAFT_CHECK_PATH,
    body: { factory, scorer },
    said: DraftChecked,
  });

/** Asks the runtime to publish the draft: a branch of its own, one commit, a pull request. */
export const sendPublish = (
  acting: Acting,
  factory: string,
  scorer: ScorerDraft,
) =>
  sendAct(acting, {
    path: DRAFT_PUBLISH_PATH,
    body: { factory, scorer },
    said: DraftPublished,
  });
