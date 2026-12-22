/**
 * What the components of a view are made of (`view.ts`): names, sizes, times, links and typed
 * values. The shapes are the kit's (`app/src/kit/`), so nothing is converted to be drawn.
 */
import { z } from "zod";
import { addressOf } from "./place.js";

export const Words = z
  .string()
  .refine((text) => text.trim() !== "", "has no words");

/** Names a column, a row, a field or a component. The parts of a view are looked up by it. */
export const Name = z
  .string()
  .regex(/^[\w-][\w.:-]*$/, "is no name: letters, digits, `-`, `_`, `.`, `:`")
  .refine((name) => !(name in Object.prototype), "is a reserved word");

export const Step = z.enum(["small", "medium", "large", "fill"]);
export const Gap = z.enum(["small", "medium", "large"]);
export const Time = z.iso.datetime({
  offset: true,
  error: "is no time like 2026-12-22T14:05:00Z",
});
export const Count = z.number().int().nonnegative();
export const Numbers = z.array(z.number().nullable());

const NOT_FOLLOWED =
  "is not followed: a link is an http or https address, or a path inside the control room";

export const To = z.discriminatedUnion(
  "kind",
  [
    z
      .strictObject({ kind: z.literal("outside"), url: z.string() })
      .refine((to) => addressOf(to) !== undefined, {
        path: ["url"],
        error: NOT_FOLLOWED,
      }),
    z
      .strictObject({ kind: z.literal("inside"), path: z.string() })
      .refine((to) => addressOf(to) !== undefined, {
        path: ["path"],
        error: NOT_FOLLOWED,
      }),
  ],
  { error: "is `outside` (with a `url`) or `inside` (with a `path`)" },
);

export const State = z.strictObject({
  tone: z.enum(["neutral", "good", "warning", "bad", "pending"]),
  word: Words,
});

export const Value = z.discriminatedUnion(
  "type",
  [
    z.strictObject({ type: z.literal("text"), text: z.string() }),
    z.strictObject({
      type: z.literal("number"),
      value: z.number().nullable(),
      unit: Words.exactOptional(),
    }),
    z.strictObject({ type: z.literal("time"), at: Time.nullable() }),
    State.extend({ type: z.literal("status") }),
    z.strictObject({ type: z.literal("link"), text: Words, to: To }),
    z.strictObject({ type: z.literal("sparkline"), values: Numbers }),
  ],
  { error: "is text, number, time, status, link or sparkline" },
);

/** Refuses the second of two items of `list` that have the same `key`. */
export const different =
  <Key extends string>(list: string, key: Key) =>
  (
    items: readonly Readonly<Record<Key, string>>[],
    context: z.RefinementCtx,
  ): void => {
    const seen = new Set<string>();
    for (const [place, item] of items.entries()) {
      if (seen.has(item[key]))
        context.addIssue({
          code: "custom",
          path: [place, key],
          message: `is used twice in ${list}`,
        });
      seen.add(item[key]);
    }
  };
