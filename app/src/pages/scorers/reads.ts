/**
 * What the Scorers page reads: `/api/measure` with the factory's files (`?factory=<id>`), and of it
 * the scorers of that factory. One request, asked for again when a task of the factory writes an
 * event, since a verdict is one.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { CALLED } from "../../data/title.ts";

const Verdict = z.object({
  taskId: z.string(),
  target: z.string(),
  label: z.string(),
  passed: z.boolean(),
  reason: z.string(),
  at: z.string(),
  // What the task is called, where the server looked the task up.
  ...CALLED,
  title: z.string().optional(),
});

const Side = z.object({ n: z.number(), agreed: z.number() });

/** The counts of an agreement record: they hold no verdict, so they are given at any time. */
export const Agreement = z.object({
  n: z.number(),
  failed: Side,
  passed: Side,
  kappa: z.number().nullable(),
  models: z.array(z.object({ model: z.string(), n: z.number() })),
  computedAt: z.string(),
});

const Cost = z.object({
  judgeCalls: z.number(),
  usd: z.number().nullable(),
  estimatedUsd: z.number().nullable(),
  notReported: z.number(),
  average: z.object({ usd: z.number(), estimated: z.boolean() }).nullable(),
});

/** There only for a validated scorer: the server leaves the grades of every other one out. */
const Grades = z.object({
  verdicts: z.number(),
  passed: z.number(),
  passRate: z.number().nullable(),
  last: z.array(Verdict),
});

const Week = z.object({
  from: z.string(),
  verdicts: z.number(),
  // Absent where the scorer's grades are hidden.
  passed: z.number().optional(),
  passRate: z.number().nullable().optional(),
  // How many tasks the verdicts are of. Absent from a server that does not count them.
  tasks: z.number().optional(),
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
  // The scorer's file by its name in the factory's folder, and its rubric. Absent from an older server.
  file: z.string().optional(),
  rubric: z.string().optional(),
});

const Scorer = z.object({
  factory: z.object({ id: z.string() }),
  slug: z.string(),
  name: z.string(),
  validated: z.boolean(),
  /** Why it is not validated. */
  reason: z.string().optional(),
  agreement: Agreement.optional(),
  minSamples: z.number(),
  minAgreement: z.number(),
  labelled: z.number(),
  /** The tasks it graded, all time. */
  graded: z.number(),
  cost: Cost,
  sameTwice: z
    .object({ same: z.number(), n: z.number(), of: z.number() })
    .optional(),
  rubricUnclear: z.boolean(),
  grades: Grades.optional(),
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
  /** By week, how many tasks any scorer scored. */
  tasksScored: z
    .array(z.object({ from: z.string(), tasks: z.number() }))
    .optional(),
});

export type ScorerData = z.infer<typeof Scorer>;
export type AgreementData = z.infer<typeof Agreement>;
export type CostData = z.infer<typeof Cost>;
export type VerdictData = z.infer<typeof Verdict>;
export type WeekData = z.infer<typeof Week>;

export interface ScorersData {
  readonly now: string;
  /** Of this factory, by slug. */
  readonly scorers: readonly ScorerData[];
  /** Whether the server read the factory's files: without them no scorer says how it scores. */
  readonly filesRead: boolean;
  /** How many tasks were scored in the weeks the server gives; undefined when it does not say. */
  readonly tasksScored: number | undefined;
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
      const answer = Answer.parse(await reply.json());
      const { now, scorers, suites, tasksScored } = answer;
      return {
        now,
        scorers: scorers.filter((scorer) => scorer.factory.id === factory),
        filesRead: suites !== undefined,
        tasksScored: tasksScored?.reduce((sum, week) => sum + week.tasks, 0),
      };
    },
    meta: { follows: [{ factory, kind: "tasks" }] },
  });
