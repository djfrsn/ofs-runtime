/**
 * The answer of `GET /api/measure`, parsed where it enters the page. Each schema is declared as
 * producing the server's own type (`api-types.ts`), so the compiler fails here when the two drift
 * apart, and an answer of another form is an error the view shows, never a value it trusts.
 */
import { z } from "zod";
import type {
  AgreementView,
  BenchCellView,
  BenchChartPointView,
  BenchConfigurationView,
  BenchRunRowView,
  BenchRunView,
  BenchTrialView,
  FactoryRefView,
  MeasureResponse,
  ScorerRowView,
  ScoreVerdictView,
} from "../../../../src/ui/web/api-types.ts";

const factoryRef: z.ZodType<FactoryRefView> = z.object({
  id: z.string(),
  name: z.string(),
});

const verdict: z.ZodType<ScoreVerdictView> = z.object({
  taskId: z.string(),
  target: z.string(),
  label: z.string(),
  passed: z.boolean(),
  reason: z.string(),
  at: z.string(),
});

const agreement: z.ZodType<AgreementView> = z.object({
  n: z.number(),
  agreement: z.number().nullable(),
  kappa: z.number().nullable(),
  minSamples: z.number().nullable(),
  minAgreement: z.number().nullable(),
  computedAt: z.string().exactOptional(),
});

const scorer: z.ZodType<ScorerRowView> = z.object({
  factory: factoryRef,
  slug: z.string(),
  name: z.string(),
  validated: z.boolean(),
  state: z.string(),
  agreement: agreement.exactOptional(),
  verdicts: z.number(),
  passed: z.number(),
  passRate: z.number().nullable(),
  last: z.array(verdict),
});

const trial: z.ZodType<BenchTrialView> = z.object({
  trial: z.number(),
  outcome: z.string(),
  ran: z.boolean(),
  reason: z.string().exactOptional(),
  durationMs: z.number().nullable(),
  costUsd: z.number().nullable(),
  judge: z.string().exactOptional(),
});

const cell: z.ZodType<BenchCellView> = z.object({
  configuration: z.string(),
  task: z.string(),
  trials: z.array(trial),
});

const configuration: z.ZodType<BenchConfigurationView> = z.object({
  name: z.string(),
  overrides: z.string(),
  trials: z.number(),
  ran: z.number(),
  pass: z.number(),
  fail: z.number(),
  codePassRate: z.number().nullable(),
  notRunReason: z.string().exactOptional(),
  costUsd: z.number().nullable(),
  costReported: z.number(),
  meanDurationMs: z.number().nullable(),
});

const chartPoint: z.ZodType<BenchChartPointView> = z.object({
  configuration: z.string(),
  costUsd: z.number(),
  passRate: z.number(),
  ran: z.number(),
});

const runRow: z.ZodType<BenchRunRowView> = z.object({
  factory: factoryRef,
  runId: z.string(),
  suite: z.string(),
  startedAt: z.string().exactOptional(),
  configurations: z.number(),
  tasks: z.number(),
  trials: z.number(),
  problem: z.string().exactOptional(),
});

const run: z.ZodType<BenchRunView> = z.object({
  factory: factoryRef,
  runId: z.string(),
  suite: z.object({ slug: z.string(), name: z.string() }),
  target: z.string(),
  startedAt: z.string().exactOptional(),
  endedAt: z.string().exactOptional(),
  trialsPerTask: z.number(),
  judgeModel: z.string().exactOptional(),
  configurations: z.array(configuration),
  tasks: z.array(z.object({ slug: z.string(), title: z.string() })),
  cells: z.array(cell),
  judge: z.object({
    verdicts: z.number(),
    costUsd: z.number().nullable(),
    costReported: z.number(),
  }),
  chart: z.object({
    points: z.array(chartPoint),
    omitted: z.array(
      z.object({ configuration: z.string(), reason: z.string() }),
    ),
  }),
});

export const measureSchema: z.ZodType<MeasureResponse> = z.object({
  now: z.string(),
  factories: z.array(factoryRef),
  scorers: z.array(scorer),
  runs: z.array(runRow),
  run: run.exactOptional(),
  runProblem: z
    .object({ runId: z.string(), message: z.string() })
    .exactOptional(),
});
