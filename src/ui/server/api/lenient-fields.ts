/**
 * Small pieces the folds of the evidence, course and visit routes share: reading a list of a
 * payload one item at a time, and setting an optional field of an answer only when the log holds
 * a value for it. They sit beside `numbers/payload.ts`, which reads the single fields.
 */
import { z } from "zod";
import { textOf } from "../../../numbers/payload.js";

const List = z.array(z.unknown());

/** The items of `value` when it is a list; none otherwise. Each item is still to be decoded. */
export function listOf(value: unknown): unknown[] {
  const parsed = List.safeParse(value);
  return parsed.success ? parsed.data : [];
}

/** The strings of `value` when it is a list; an item of another kind is left out. */
export function textsOf(value: unknown): string[] {
  const out: string[] = [];
  for (const item of listOf(value)) {
    const text = textOf(item);
    if (text !== undefined) out.push(text);
  }
  return out;
}

/** Sets `target[key]` when there is a value: an optional field of an answer is absent, never undefined. */
export function setIf<T extends object, K extends keyof T>(
  target: T,
  key: K,
  value: T[K] | undefined,
): void {
  if (value !== undefined) target[key] = value;
}
