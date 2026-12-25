/**
 * What the Benchmarks page reads of a queued run (`GET /api/bench-run`) and of the commits a run can
 * be read from (`GET /api/bench-source`). The answers are those of
 * `src/ui/server/api/bench-run-types.ts` and `bench-source-types.ts`.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { readOr } from "../task/depth-reads.ts";

const Trial = z.object({
  configuration: z.string(),
  task: z.string(),
  trial: z.number(),
  state: z.enum(["waiting", "running", "ended"]),
  startedAt: z.string().optional(),
  outcome: z.string().optional(),
  ran: z.boolean().optional(),
  outOfTime: z.boolean().optional(),
  durationMs: z.number().optional(),
});

const Run = z.object({
  factory: z.object({ id: z.string() }),
  runId: z.string(),
  plan: z.object({
    name: z.string(),
    suite: z.object({ slug: z.string(), name: z.string() }),
    factory: z.object({ commit: z.string(), branch: z.string().optional() }),
    configurations: z.array(z.string()),
    tasks: z.array(z.string()),
    trials: z.number(),
    leftOut: z
      .array(z.object({ task: z.string(), reason: z.string() }))
      .optional(),
  }),
  state: z.string(),
  now: z.boolean(),
  queuedAt: z.string(),
  startedAt: z.string().optional(),
  endedAt: z.string().optional(),
  cancelled: z
    .object({
      at: z.string(),
      by: z.object({ name: z.string() }).optional().catch(undefined),
    })
    .optional(),
  waiting: z.string().optional(),
  trials: z.array(Trial),
  costUsd: z.number().nullable(),
  costUnknown: z.number(),
  estimate: z.object({
    configurations: z.array(
      z.object({ left: z.number(), durationMs: z.number().nullable() }),
    ),
    durationMs: z.number().nullable(),
  }),
});

export type BenchRunData = z.infer<typeof Run>;
export type BenchRunTrial = z.infer<typeof Trial>;

export const benchRunPath = (run: string) =>
  `/api/bench-run?run=${encodeURIComponent(run)}`;

/** Null for a run the queue does not have: one of a version that queued none. */
export const benchRunQuery = (ask: Ask, factory: string, run: string) =>
  queryOptions({
    queryKey: ["bench-run", run],
    queryFn: () => readOr(ask, benchRunPath(run), Run),
    meta: { follows: [{ factory, kind: "bench" }] },
  });

const Source = z.object({
  present: z.object({
    branch: z.string().optional(),
    commit: z.string().optional(),
    problem: z.string().optional(),
  }),
  branches: z.array(z.object({ name: z.string(), commit: z.string() })),
  more: z.number(),
});

export type BenchSourceData = z.infer<typeof Source>;

export const benchSourcePath = (factory: string) =>
  `/api/bench-source?factory=${encodeURIComponent(factory)}`;

/** Null from a server that does not say: a run is then of the factory's present commit. */
export const benchSourceQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["bench-source", factory],
    queryFn: () => readOr(ask, benchSourcePath(factory), Source),
  });
