/**
 * What the Scorers page reads: `/api/measure` with the factory's files (`?factory=<id>`), and of it
 * the scorers of that factory. One request, asked for again when a task of the factory writes an
 * event, since a verdict is one.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";

const Verdict = z.object({
  taskId: z.string(),
  target: z.string(),
  label: z.string(),
  passed: z.boolean(),
  reason: z.string(),
  at: z.string(),
});

const Agreement = z.object({
  n: z.number(),
  agreement: z.number().nullable(),
  kappa: z.number().nullable(),
  minSamples: z.number().nullable(),
  minAgreement: z.number().nullable(),
  computedAt: z.string().optional(),
});

const Week = z.object({
  from: z.string(),
  verdicts: z.number(),
  passed: z.number(),
  passRate: z.number().nullable(),
});

/** What the scorer's file says. A kind of target this page does not know is read as none. */
const Config = z.object({
  description: z.string().optional(),
  samplingRate: z.number(),
  target: z.object({
    kind: z.enum(["workers", "stages", "task"]),
    names: z.array(z.string()),
  }),
  model: z.string().optional(),
  passingScore: z.number(),
  labels: z.array(
    z.object({
      value: z.string(),
      score: z.number(),
      description: z.string().optional(),
    }),
  ),
  rubricDigest: z.string(),
  minSamples: z.number(),
  minAgreement: z.number(),
});

const Scorer = z.object({
  factory: z.object({ id: z.string() }),
  slug: z.string(),
  name: z.string(),
  validated: z.boolean(),
  state: z.string(),
  agreement: Agreement.optional(),
  verdicts: z.number(),
  passed: z.number(),
  passRate: z.number().nullable(),
  last: z.array(Verdict),
  // Absent where the server is of a version that does not say, or cannot read the factory's files.
  weekly: z.array(Week).optional(),
  config: Config.optional().catch(undefined),
});

const Answer = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  scorers: z.array(Scorer),
  /** There when the factory's files were read. */
  suites: z.array(z.unknown()).optional(),
});

export type ScorerData = z.infer<typeof Scorer>;
export type VerdictData = z.infer<typeof Verdict>;
export type WeekData = z.infer<typeof Week>;
export type ConfigData = z.infer<typeof Config>;

export interface ScorersData {
  readonly now: string;
  /** Of this factory, by slug. */
  readonly scorers: readonly ScorerData[];
  /** Whether the server read the factory's files: without them no scorer says how it scores. */
  readonly filesRead: boolean;
}

export const measurePath = (factory: string) =>
  `/api/measure?factory=${encodeURIComponent(factory)}`;

export const scorersQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["measure", factory, "scorers"],
    queryFn: async (): Promise<ScorersData> => {
      const path = measurePath(factory);
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      const { now, scorers, suites } = Answer.parse(await reply.json());
      return {
        now,
        scorers: scorers.filter((scorer) => scorer.factory.id === factory),
        filesRead: suites !== undefined,
      };
    },
    meta: { follows: [{ factory, kind: "tasks" }] },
  });
