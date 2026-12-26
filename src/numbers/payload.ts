/**
 * Reading the payload of an event. The log is untrusted input that this version may not know
 * every type or field of, so each value is decoded where it is read, one field at a time: a field
 * of the wrong kind reads as absent and never makes the rest of the payload unreadable.
 *
 * An absent field is answered before the schema is asked: a parse that fails makes objects, and over a
 * long log those of the absent fields were tens of megabytes of the control room's memory.
 */
import { z } from "zod";

/** A mapping: any object that is not null and not an array. */
const Mapping = z.looseObject({});
/** Any number, NaN and the infinities included: what a field holding a number may hold. */
const AnyNumber = z.union([
  z.number(),
  z.nan(),
  z.literal(Number.POSITIVE_INFINITY),
  z.literal(Number.NEGATIVE_INFINITY),
]);
/** A finite number. */
const Finite = z.number();
const Text = z.string();
const Flag = z.boolean();

/** The fields of a payload or of a mapping inside one; each value is still to be decoded. */
export type PayloadFields = z.infer<typeof Mapping>;

/** The fields of `value` when it is a mapping; undefined otherwise. */
export function mappingOf(value: unknown): PayloadFields | undefined {
  if (value === undefined) return undefined;
  const parsed = Mapping.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** The fields of `value` when it is a mapping; no field otherwise. */
export function fieldsOf(value: unknown): PayloadFields {
  return mappingOf(value) ?? {};
}

/** `value` when it is a string. */
export function textOf(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  const parsed = Text.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/**
 * The name of a task as an event says it, on `target`: `task.created` with the one it was started
 * with, or a `task.renamed` after it with the newest. An event without one leaves no name. One made
 * from the request stands in until there is a title.
 */
export function takeName(
  target: { name?: string; standIn?: true },
  payload: unknown,
): void {
  const fields = fieldsOf(payload);
  const name = textOf(fields["name"]);
  if (name === undefined) delete target.name;
  else target.name = name;
  if (fields["nameFrom"] === "derived") target.standIn = true;
  else delete target.standIn;
}

/** `value` when it is a number of any kind (NaN and the infinities included). */
export function numberOf(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  const parsed = AnyNumber.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** `value` when it is a finite number. */
export function finiteOf(value: unknown): number | undefined {
  if (value === undefined) return undefined;
  const parsed = Finite.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** `value` when it is a boolean. */
export function flagOf(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  const parsed = Flag.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}
