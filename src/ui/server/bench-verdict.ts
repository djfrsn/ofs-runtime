/**
 * The verdict in a benchmark run's `report.json`, as the page is given it. It is worked out where
 * the report is written (`src/measure/verdict.ts`) and passed on as it stands; one that is not whole
 * reads as absent, since a part of a verdict would say something else. A field this does not name is
 * not passed on.
 */
import { z } from "zod";
import type { BenchVerdict } from "../../measure/verdict-types.js";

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
  outOfTime: z.number().exactOptional(),
  time: z.string().exactOptional(),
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

export const benchVerdict: z.ZodType<BenchVerdict> = z.object({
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
