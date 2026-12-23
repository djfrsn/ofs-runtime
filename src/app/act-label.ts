/**
 * What the page and its server say to each other about labelling one sample of a scorer
 * (`POST /api/act/label`). One schema for both sides, as `act.ts` has for the other acts; this
 * module imports zod alone.
 */
import { z } from "zod";

/** Where a label is sent. */
export const LABEL_PATH = "/api/act/label";

const line = (max: number) => z.string().trim().min(1).max(max);

/** A person's label for one sample: the factory's id, the scorer's slug, `<task>/<target>`, the label. */
export const LabelBody = z.strictObject({
  factory: line(200),
  scorer: line(128),
  key: line(400),
  label: line(200),
});
export type LabelBody = z.infer<typeof LabelBody>;

/** What the server says of a label it recorded: now, and only now, what the judge said. */
export const Labelled = z.object({
  key: z.string(),
  /** The task of the sample, for the way to it. */
  taskId: z.string(),
  judge: z.object({
    label: z.string(),
    score: z.number(),
    passed: z.boolean(),
    reason: z.string(),
  }),
  /** Whether the judge chose the label the person chose. */
  agrees: z.boolean(),
  /** How many samples have a label of the person now. */
  labelled: z.number(),
  /** There once the scorer has as many labels as its validation needs: the record as written. */
  agreement: z
    .object({
      n: z.number(),
      agreement: z.number().nullable(),
      kappa: z.number().nullable(),
      validated: z.boolean(),
    })
    .optional(),
});
export type Labelled = z.infer<typeof Labelled>;
