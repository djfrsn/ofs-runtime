/**
 * Pieces of the schemas the server reads files of other versions with (a benchmark report, a
 * proposal record): each field is read on its own, and one that is missing or of another kind
 * falls back to a stated value instead of failing the whole file.
 */
import { z } from "zod";

/** Any number `JSON.parse` returns, a size too large for a double (read as ±Infinity) included. */
export const jsonNumber = z.union([
  z.number(),
  z.literal(Infinity),
  z.literal(-Infinity),
]);

/** A text, or absent. */
export const optionalText = z.string().optional().catch(undefined);

/** True only when the file says `true`. */
export const flag = z.boolean().catch(false);

/** An object whose fields are each read on their own; anything that is not an object reads as `{}`. */
export function lenientObject<Fields extends z.ZodObject>(fields: Fields) {
  return fields.catch(() => fields.parse({}));
}

/** A list; anything that is not a list reads as empty. Every item counts, whatever it holds. */
export function lenientList<Item extends z.ZodType>(item: Item) {
  return z.array(item).catch([]);
}
