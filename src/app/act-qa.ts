/**
 * What the page and its server say to each other about recording what was found in a task's merged
 * change (`POST /api/act/task/qa`, the act of `ofs qa`). One schema for both sides, as `act.ts`
 * has for the other acts; this module imports zod alone. The body says which fields there are;
 * what each may hold is the runtime's to say (`src/exec/qa-ask.ts`), as for the command.
 */
import { z } from "zod";
import { Acted, TASK_ACT_PATH } from "./act.js";

/** Where a check is sent. */
export const QA_PATH = `${TASK_ACT_PATH}/qa`;

const text = z.string().max(100_000);

export const QaBody = z.strictObject({
  /** The task's id or ticket key, or the merged commit or pull request it landed. */
  task: z.string().trim().min(1).max(500),
  /** Queue one task for what was found, linked to this one. */
  fix: z.boolean().optional(),
  result: text.optional(),
  commit: text.optional(),
  note: text.optional(),
  run: text.optional(),
  replaces: z.number().optional(),
  findings: z
    .array(
      z.strictObject({
        what: text,
        severity: text.optional(),
        category: text.optional(),
        shown: text.optional(),
        file: text.optional(),
        line: z.number().optional(),
        review: text.optional(),
        cause: text.optional(),
        before: text.optional(),
      }),
    )
    .max(200)
    .optional(),
});
export type QaBody = z.infer<typeof QaBody>;

/** What the server says of a check it recorded: its number, and the task it queued for it. */
export const QaActed = Acted.extend({
  cycle: z.number(),
  fix: z.string().optional(),
});
export type QaActed = z.infer<typeof QaActed>;
