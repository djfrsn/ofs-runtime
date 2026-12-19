/**
 * Reading an event's payload leniently. A field may be missing or of another type in an old or a
 * hand-made log: each field schema below then gives its fallback instead of failing, so one odd
 * field never hides the rest of the event. Every value read here is still untrusted text.
 */
import { z } from "zod";
import type { TextRefView } from "../../../../src/ui/server/api-types.ts";

/** A text, or `undefined` when it is missing or not a string. */
export const text = z.string().optional().catch(undefined);
/** A text, or "?" when it is missing or not a string: what the current page writes for a gap. */
export const named = z.string().catch("?");
/** A finite number, or `undefined`. */
export const count = z.number().optional().catch(undefined);
/** A number written as words: the number, or "?" when it is missing. */
export const numbered = z.number().transform(String).catch("?");
/** True only when the field is the boolean `true`. */
export const yes = z.boolean().catch(false);
/** A boolean, or `undefined` when it is missing or not one. */
export const flag = z.boolean().optional().catch(undefined);
/** A list, each item written as text; an empty list when the field is not a list. */
export const strings = z
  .array(z.unknown())
  .catch([])
  .transform((items) => items.map(String));
/** A list of anything; an empty list when the field is not a list. */
export const list = z.array(z.unknown()).catch([]);

const textRefView: z.ZodType<TextRefView> = z.object({
  sha256: z.string(),
  size: z.number(),
  blob: z.boolean(),
  preview: z.string(),
  $text: z.literal(true),
});

/** A text the server reduced to a reference (`$text: true`), or `undefined`. */
export const textRef = textRefView.optional().catch(undefined);

/** Any object, or an empty one: what a payload of another kind is read as. */
const anyObject = z.looseObject({}).catch({});

/** A schema that reads any value as an object of the given fields, each with its fallback. */
export function lenient<T>(fields: z.ZodType<T>): z.ZodType<T> {
  return z.preprocess((value) => anyObject.parse(value), fields);
}

/** Pretty JSON of a value, as stored. */
export function pretty(value: unknown): string {
  return JSON.stringify(value, null, 2);
}
