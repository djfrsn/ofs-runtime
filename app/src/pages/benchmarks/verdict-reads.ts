/**
 * The verdict of a run as the server gives it (`src/measure/verdict-types.ts`): the numbers and the
 * words of what follows from it. The page writes them and works out none of its own.
 */
import { z } from "zod";

const range = z.object({ low: z.number(), high: z.number() });

const score = z.object({
  value: z.number(),
  range: range.exactOptional(),
  text: z.string(),
});

const pick = z.object({
  name: z.string().exactOptional(),
  value: z.string().exactOptional(),
  text: z.string(),
});

const recommendation = z.object({
  winner: z.string().exactOptional(),
  lead: range.extend({ of: z.string(), over: z.string() }),
  text: z.string(),
  efficient: pick,
  trades: z.array(z.string()),
  cheapest: pick,
  unknownCost: z.string().exactOptional(),
});

const configuration = z.object({
  name: z.string(),
  passed: z.number(),
  counted: z.number(),
  correctness: score.nullable(),
  quality: score.exactOptional(),
  overall: score.nullable(),
  cost: z.object({
    usd: z.number().nullable(),
    known: z.boolean(),
    text: z.string(),
    note: z.string(),
  }),
  time: z.string().exactOptional(),
  outOfTime: z.number().exactOptional(),
  judge: z
    .enum(["Same model", "Same company", "Other company"])
    .exactOptional(),
});

const task = z.object({
  slug: z.string(),
  title: z.string(),
  check: z.literal(true).exactOptional(),
  cells: z.array(
    z.object({
      configuration: z.string(),
      passed: z.number(),
      counted: z.number(),
      grade: z.number().exactOptional(),
    }),
  ),
});

export const Verdict = z.object({
  recommendation: recommendation.exactOptional(),
  why: z.string().exactOptional(),
  summary: z.string(),
  trials: z.object({
    counted: z.number(),
    planned: z.number(),
    notes: z.array(z.string()),
  }),
  overall: z.string(),
  quality: z.object({ scorer: z.string(), judge: z.string() }).exactOptional(),
  configurations: z.array(configuration),
  tasks: z.array(task),
  check: z.string().exactOptional(),
});

export type VerdictData = z.infer<typeof Verdict>;
export type VerdictConfigurationData = z.infer<typeof configuration>;
