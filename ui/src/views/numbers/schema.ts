/**
 * The answer of `GET /api/numbers`, parsed where it enters the page. Each schema is declared as
 * producing the server's own type, so the compiler fails here when the two drift apart.
 */
import { z } from "zod";
import type {
  DenialMeasureView,
  InterventionView,
  MeasureView,
  NamedMeasureView,
  NumbersGroupView,
  NumbersResponse,
  RangeKindView,
  SplitKindView,
} from "../../../../src/ui/server/api-types.ts";
import { factoryRefSchema } from "../../data/schemas.ts";

const rangeKind: z.ZodType<RangeKindView> = z.enum([
  "today",
  "7d",
  "30d",
  "90d",
  "all",
]);

const splitKind: z.ZodType<SplitKindView> = z.enum([
  "none",
  "worker",
  "model",
  "adapter",
]);

const measure: z.ZodType<MeasureView> = z.object({
  value: z.number().nullable(),
  tasks: z.array(z.string()),
});

const named: z.ZodType<NamedMeasureView> = z.object({
  value: z.number().nullable(),
  tasks: z.array(z.string()),
  name: z.string(),
});

const denial: z.ZodType<DenialMeasureView> = z.object({
  value: z.number().nullable(),
  tasks: z.array(z.string()),
  name: z.string(),
  examples: z.array(z.string()),
  reasons: z
    .array(z.object({ reason: z.string(), count: z.number() }))
    .optional(),
});

const intervention: z.ZodType<InterventionView> = z.object({
  count: measure,
  mean: z.number().nullable(),
});

const group: z.ZodType<NumbersGroupView> = z.object({
  key: z.string(),
  tasks: z.number(),
  completed: measure,
  failed: measure,
  failedResolved: measure,
  cancelled: measure,
  cost: z.object({
    sum: measure,
    median: measure,
    estimated: measure,
    turnsEstimated: measure,
    tasksNotReported: measure,
    turnsNotReported: measure,
  }),
  interventions: z.object({
    gateAnswers: intervention,
    gateAnswersPerson: intervention,
    gateAnswersNonInteractive: intervention,
    kickbacks: intervention,
    retries: intervention,
    cancels: intervention,
  }),
  clean: z.object({ share: measure, of: z.number() }),
  timeToCompletion: z.object({ median: measure, p90: measure }),
  rework: z.object({
    stages: z.array(named),
    rejectedOutputs: measure,
    failedChecks: z.array(named),
  }),
});

export const numbersSchema: z.ZodType<NumbersResponse> = z.object({
  now: z.string(),
  range: z.object({
    kind: rangeKind,
    label: z.string(),
    from: z.string(),
    to: z.string(),
    allTime: z.boolean().exactOptional(),
  }),
  finished: z.object({ first: z.string(), last: z.string() }).exactOptional(),
  wider: z
    .object({ kind: rangeKind, label: z.string(), tasks: z.number() })
    .exactOptional(),
  split: splitKind,
  factories: z.array(factoryRefSchema),
  factory: z.string().exactOptional(),
  unreadable: z
    .object({
      kind: z.enum(["missing", "schema", "identity", "error"]),
      message: z.string(),
    })
    .exactOptional(),
  tasks: z.number(),
  finishedEver: z.number(),
  total: group,
  groups: z.array(group),
  denials: z.array(denial),
  definitions: z.record(z.string(), z.string()),
});
