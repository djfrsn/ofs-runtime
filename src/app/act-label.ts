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

const Side = z.object({ n: z.number(), agreed: z.number() });

/** What the judge said of one sample the person labelled, beside their label. */
const Compared = z.object({
  key: z.string(),
  /** The task of the sample, for the way to it. */
  taskId: z.string(),
  label: z.string(),
  judge: z.object({
    label: z.string(),
    score: z.number(),
    passed: z.boolean(),
    reason: z.string(),
  }),
  /** Whether both labels are on the same side of the passing score. */
  agrees: z.boolean(),
});

/** What the server says of a label it recorded: what the judge said only after the last one. */
export const Labelled = z.object({
  key: z.string(),
  taskId: z.string(),
  /** How many samples have a label of the person now, and how many of the walk wait for one. */
  labelled: z.number(),
  left: z.number(),
  /** There once the walk is over: the judge's verdict on every sample that has a label. */
  verdicts: z.array(Compared).optional(),
  /** There with the verdicts: the agreement record as written. */
  agreement: z
    .object({
      n: z.number(),
      failed: Side,
      passed: Side,
      agreement: z.number().nullable(),
      kappa: z.number().nullable(),
      validated: z.boolean(),
      /** What is missing for it to be validated. */
      missing: z.string().optional(),
    })
    .optional(),
});
export type Labelled = z.infer<typeof Labelled>;
