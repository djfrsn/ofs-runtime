/**
 * The check of what a plugin answers to a delivery (docs/plugins.md, "What a plugin may answer") or
 * to a job ("Jobs"): records, each within the limits below, about a task of the delivery or, from a
 * job, of the factory, and covered by a permission; and a job's checkpoint. An answer with one
 * wrong record is refused whole.
 */
import { z } from "zod";
import { checkView } from "../app/view.js";
import type { PublishedEvent } from "../published/events.js";
import { PluginError } from "./errors.js";
import { problemsText, type PluginManifest } from "./manifest.js";
import { measureSchema, valueProblem } from "./measures.js";
import {
  CHECKPOINT_BYTES,
  type Declarations,
  type Observation,
  type PluginRecord,
  type SignalRecord,
  type ViewDeclaration,
  type ViewRecord,
} from "./protocol.js";

/** The limits of an answer. A text is as long as a text of a view may be. */
const RECORD_LIMITS = {
  recordsPerAnswer: 500,
  textChars: 2000,
  idChars: 200,
  urlChars: 2000,
} as const;

const { recordsPerAnswer, textChars, idChars, urlChars } = RECORD_LIMITS;

/** A short word of the plugin's own. It has no slash: `kindOf` in `src/improve` relies on that. */
const nameSchema = z
  .string()
  .regex(/^[a-z0-9][a-z0-9.-]{0,63}$/, "is not a name in lower case");

const linkSchema = z.union([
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
]);

const observationSchema = z.strictObject({
  record: z.literal("observation"),
  id: z.string().min(1).max(idChars),
  task: z.string(),
  time: z.iso.datetime(),
  kind: nameSchema,
  status: z.enum(["neutral", "good", "warning", "bad", "pending"]),
  text: z.string().max(textChars),
  link: linkSchema.exactOptional(),
}) satisfies z.ZodType<Observation>;

const signalSchema = z.strictObject({
  record: z.literal("signal"),
  id: z.string().min(1).max(idChars),
  task: z.string(),
  time: z.iso.datetime(),
  kind: nameSchema,
  reason: nameSchema,
  text: z.string().min(1).max(textChars),
  link: linkSchema,
}) satisfies z.ZodType<SignalRecord>;

/** The frame of a view record; what the view holds is checked by `checkView`, as a page's is. */
const viewSchema = z.strictObject({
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
}) satisfies z.ZodType<ViewRecord>;

const recordsSchema = z
  .array(
    z.discriminatedUnion("record", [
      observationSchema,
      viewSchema,
      measureSchema,
      signalSchema,
    ]),
  )
  .max(recordsPerAnswer);

const answerSchema = z
  .strictObject({ records: recordsSchema.optional() })
  .nullable();

const jobAnswerSchema = z.strictObject({
  records: recordsSchema,
  checkpoint: z.json(),
});

/** The permission each kind of record needs. */
const NEEDS = {
  observation: { what: "an observation", permission: "storage:own" },
  view: { what: "a view", permission: "ui:contribute" },
  measure: { what: "a measure", permission: "metrics:contribute" },
  signal: { what: "a signal", permission: "improve:contribute" },
} as const;

/** Who gave an answer: the plugin, and what it declared. */
interface AnswerFrom {
  readonly plugin: Pick<PluginManifest, "permissions">;
  /** What it declared with `register` in this start. */
  readonly declared: Pick<Declarations, "views" | "measures">;
}

/** What the records of an answer are checked against. */
interface AnswerTo extends AnswerFrom {
  /** What it answered: `a delivery`, `a job`. */
  readonly what: string;
  /** The tasks a record may be about, in words. */
  readonly tasks: string;
  /** Which of the tasks that are named are among them. */
  readonly tasksAmong: (named: readonly string[]) => ReadonlySet<string>;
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

/** What is wrong with a record beside its shape and its task. */
function problemsOf(
  record: PluginRecord,
  { views, measures = [] }: AnswerFrom["declared"],
): string[] {
  if (record.record === "view") return viewProblems(record, views);
  const problem =
    record.record === "measure" ? valueProblem(record, measures) : undefined;
  return problem === undefined ? [] : [problem];
}

/** Holds the records to the rules their shape does not say; throws at the first that breaks one. */
function checkRecords(
  records: readonly PluginRecord[],
  { plugin, declared, what, tasks, tasksAmong }: AnswerTo,
): void {
  const named = records.flatMap(({ task }) =>
    task === undefined ? [] : [task],
  );
  const found = tasksAmong(named);
  for (const [at, record] of records.entries()) {
    const needed = NEEDS[record.record];
    if (!plugin.permissions.includes(needed.permission))
      throw new PluginError(
        `answered ${what} with a record its permissions do not cover: ${needed.what} needs ${needed.permission}`,
      );
    const problems = problemsOf(record, declared);
    const [problem] = problems;
    if (problem !== undefined)
      throw new PluginError(
        `answered ${what} with what is not valid: records.${at}.${problem}${problems.length > 1 ? ` (and ${problems.length - 1} more)` : ""}`,
      );
    if (record.task !== undefined && !found.has(record.task))
      throw new PluginError(
        `answered ${what} with what is not valid: records.${at}.task: ${JSON.stringify(record.task)} is not ${tasks}`,
      );
  }
}

/** The records of an answer to a delivery, checked; throws a `PluginError` that says what is wrong. */
export function checkAnswer(
  given: unknown,
  { events, ...from }: AnswerFrom & { events: readonly PublishedEvent[] },
): readonly PluginRecord[] {
  const read = answerSchema.safeParse(given);
  if (!read.success)
    throw new PluginError(
      `answered a delivery with what is not valid: ${problemsText(read.error)}`,
    );
  const records = read.data?.records ?? [];
  checkRecords(records, {
    ...from,
    what: "a delivery",
    tasks: "the task of an event of this delivery",
    tasksAmong: () => new Set(events.map((event) => event.task.id)),
  });
  return records;
}

/** The answer to a job, checked as `checkAnswer` does, with its checkpoint as the JSON that is kept. */
export function checkJobAnswer(
  given: unknown,
  from: AnswerFrom & Pick<AnswerTo, "tasksAmong">,
) {
  const read = jobAnswerSchema.safeParse(given);
  if (!read.success)
    throw new PluginError(
      `answered a job with what is not valid: ${problemsText(read.error)}`,
    );
  const { records } = read.data;
  const checkpoint = JSON.stringify(read.data.checkpoint);
  const bytes = Buffer.byteLength(checkpoint);
  if (bytes > CHECKPOINT_BYTES)
    throw new PluginError(
      `answered a job with a checkpoint of ${bytes} bytes, over the limit of ${CHECKPOINT_BYTES} bytes`,
    );
  checkRecords(records, {
    ...from,
    what: "a job",
    tasks: "a task of the factory",
  });
  return { records, checkpoint };
}
