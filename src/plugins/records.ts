/**
 * The check of what a plugin answers to a delivery (docs/plugins.md, "What a plugin may answer"):
 * records only, each within the limits below, about a task of the delivery, and covered by a
 * permission. An answer with one wrong record is refused whole.
 */
import { z } from "zod";
import type { PublishedEvent } from "../published/events.js";
import { PluginError } from "./errors.js";
import { problemsText, type PluginManifest } from "./manifest.js";
import type { Observation, PluginRecord } from "./protocol.js";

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

const answerSchema = z
  .strictObject({
    records: z.array(observationSchema).max(recordsPerDelivery).optional(),
  })
  .nullable();

/** The permission each kind of record needs. */
const NEEDS = { observation: "storage:own" } as const;

/** The records of an answer, checked; throws a `PluginError` that says what is wrong. */
export function checkAnswer(
  given: unknown,
  plugin: Pick<PluginManifest, "permissions">,
  events: readonly PublishedEvent[],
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
        `answered a delivery with a record its permissions do not cover: an ${record.record} needs ${needed}`,
      );
    if (!tasks.has(record.task))
      throw new PluginError(
        `answered a delivery with what is not valid: records.${at}.task: ${JSON.stringify(record.task)} is not the task of an event of this delivery`,
      );
  }
  return records;
}
