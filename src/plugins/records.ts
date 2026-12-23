/**
 * The check of what a plugin answers to a delivery (docs/plugins.md, "What a plugin may answer"):
 * records only, each within the limits below, about a task of the delivery, and covered by a
 * permission. An answer with one wrong record is refused whole.
 */
import { z } from "zod";
import { checkView } from "../app/view.js";
import type { PublishedEvent } from "../published/events.js";
import { PluginError } from "./errors.js";
import { problemsText, type PluginManifest } from "./manifest.js";
import type {
  Observation,
  PluginRecord,
  ViewDeclaration,
  ViewRecord,
} from "./protocol.js";

/** The limits of an answer. A text is as long as a text of a view may be. */
const RECORD_LIMITS = {
  recordsPerDelivery: 100,
  textChars: 2000,
  idChars: 200,
  urlChars: 2000,
} as const;

const { recordsPerDelivery, textChars, idChars, urlChars } = RECORD_LIMITS;

const observationSchema: z.ZodType<Observation> = z.strictObject({
  record: z.literal("observation"),
  id: z.string().min(1).max(idChars),
  task: z.string(),
  time: z.iso.datetime(),
  kind: z
    .string()
    .regex(/^[a-z0-9][a-z0-9.-]{0,63}$/, "is not a name in lower case"),
  status: z.enum(["neutral", "good", "warning", "bad", "pending"]),
  text: z.string().max(textChars),
  link: z
    .union([
      z.strictObject({
        kind: z.literal("outside"),
        url: z
          .string()
          .max(urlChars)
          .regex(/^https?:\/\//, "is not an http or https address"),
      }),
      z.strictObject({
        kind: z.literal("inside"),
        path: z.string().max(urlChars).startsWith("/"),
      }),
    ])
    .exactOptional(),
});

/** The frame of a view record; what the view holds is checked by `checkView`, as a page's is. */
const viewSchema: z.ZodType<ViewRecord> = z.strictObject({
  record: z.literal("view"),
  view: z.looseObject({
    id: z.string(),
    attach: z.enum(["task", "factory", "page"]),
    title: z.string(),
    components: z.number(),
    body: z.array(z.unknown()),
  }),
  task: z.string().exactOptional(),
  time: z.iso.datetime(),
});

const answerSchema = z
  .strictObject({
    records: z
      .array(z.union([observationSchema, viewSchema]))
      .max(recordsPerDelivery)
      .optional(),
  })
  .nullable();

/** The permission each kind of record needs. */
const NEEDS = { observation: "storage:own", view: "ui:contribute" } as const;

/** What an answer is checked against: the plugin, what it declared, and what it was delivered. */
export interface AnswerTo {
  readonly plugin: Pick<PluginManifest, "permissions">;
  /** The views it declared with `register` in this start. */
  readonly views: readonly ViewDeclaration[];
  readonly events: readonly PublishedEvent[];
}

/**
 * What is wrong with a view record beside its task: it is of a view the plugin declared, attached
 * where it declared it, and it passes the check a page draws by.
 */
function viewProblems(
  { view, task }: ViewRecord,
  declared: readonly ViewDeclaration[],
): string[] {
  const known = declared.find(({ id }) => id === view.id);
  if (known === undefined)
    return [
      `view.id: ${JSON.stringify(view.id)} is no view it declared with register`,
    ];
  if (known.attach !== view.attach)
    return [`view.attach: it declared ${view.id} on ${known.attach}`];
  if ((task !== undefined) !== (view.attach === "task"))
    return [
      view.attach === "task"
        ? "task: a view that attaches to a task names the task it is of"
        : `task: a view that attaches to a ${view.attach} is of no task`,
    ];
  const checked = checkView(view);
  return checked.ok
    ? []
    : checked.problems.map(({ path, message }) => `view.${path}: ${message}`);
}

/** The records of an answer, checked; throws a `PluginError` that says what is wrong. */
export function checkAnswer(
  given: unknown,
  { plugin, views, events }: AnswerTo,
): readonly PluginRecord[] {
  const read = answerSchema.safeParse(given);
  if (!read.success)
    throw new PluginError(
      `answered a delivery with what is not valid: ${problemsText(read.error)}`,
    );
  const records = read.data?.records ?? [];
  const tasks = new Set(events.map((event) => event.task.id));
  for (const [at, record] of records.entries()) {
    const needed = NEEDS[record.record];
    if (!plugin.permissions.includes(needed))
      throw new PluginError(
        `answered a delivery with a record its permissions do not cover: ${record.record === "view" ? "a view" : "an observation"} needs ${needed}`,
      );
    const problems =
      record.record === "view" ? viewProblems(record, views) : [];
    const [problem] = problems;
    if (problem !== undefined)
      throw new PluginError(
        `answered a delivery with what is not valid: records.${at}.${problem}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ""}`,
      );
    if (record.task !== undefined && !tasks.has(record.task))
      throw new PluginError(
        `answered a delivery with what is not valid: records.${at}.task: ${JSON.stringify(record.task)} is not the task of an event of this delivery`,
      );
  }
  return records;
}
