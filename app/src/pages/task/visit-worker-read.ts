/** What the page of a task reads of one worker of a visit: a part of `reads.ts`. */
import { z } from "zod";

/** One worker of a visit. Its place among them, from 1, names its conversation. */
export const VisitWorker = z.object({
  name: z.string(),
  /** Which of the visit's workers of that name it is, from 2. */
  again: z.number().optional(),
  /** The key of its conversation, without the task's prefix. */
  session: z.string(),
  turns: z.number(),
  turnsBegun: z.number().optional(),
});
export type VisitWorkerData = z.infer<typeof VisitWorker>;
