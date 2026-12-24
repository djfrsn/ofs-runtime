/**
 * What the last run of the checks of a task's application found (`findings` of the task,
 * docs/guarantees.md). A kind this page does not know is shown as it is written.
 */
import { z } from "zod";

const Finding = z.object({
  id: z.string(),
  kind: z.string(),
  status: z.enum(["kept", "broken", "error"]),
  says: z.string(),
  before: z.number().nullable().optional(),
  beforeReason: z.string().optional(),
  measured: z.number().nullable(),
  limit: z.number().optional(),
  pin: z.number().nullable().optional(),
  unit: z.string(),
  message: z.string(),
});

export const Findings = z.object({
  runs: z.number(),
  at: z.string(),
  stage: z.string().optional(),
  visit: z.number(),
  kind: z.enum(["check", "command"]),
  name: z.string(),
  base: z.string().optional(),
  findings: z.array(Finding),
  errors: z.array(z.string()),
  unreadable: z.string().optional(),
});

export type FindingsData = z.infer<typeof Findings>;
export type FindingData = z.infer<typeof Finding>;
