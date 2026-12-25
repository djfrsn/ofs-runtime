/**
 * What the Metrics page reads: the numbers of one factory over a range (`/api/numbers`), in one
 * answer. Every number is the server's (`src/numbers/`); the page computes none.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";

/** One number and the ids of the tasks behind it; `null` where none was recorded, never a zero. */
const Measure = z.object({
  value: z.number().nullable(),
  tasks: z.array(z.string()),
});

/** A number about one named thing: a stage, a check, a class of refused request. */
const Named = Measure.extend({
  name: z.string(),
  /** Of a refused request: some of them as they were asked. */
  examples: z.array(z.string()).optional(),
  /** Of a refused request: why, the most frequent reason first. Absent from an older server. */
  reasons: z
    .array(z.object({ reason: z.string(), count: z.number() }))
    .optional(),
});

const Intervention = z.object({
  count: Measure,
  mean: z.number().nullable(),
});

/** The numbers over one set of tasks: the whole range, or one group of a split. */
const Group = z.object({
  /** The worker, model or adapter of a group; empty for the whole range. */
  key: z.string(),
  tasks: z.number(),
  completed: Measure,
  failed: Measure,
  failedResolved: Measure,
  cancelled: Measure,
  cost: z.object({
    sum: Measure,
    median: Measure,
    estimated: Measure,
    tasksNotReported: Measure,
    turnsNotReported: Measure,
  }),
  interventions: z.object({
    gateAnswers: Intervention,
    gateAnswersPerson: Intervention,
    gateAnswersNonInteractive: Intervention,
    kickbacks: Intervention,
    retries: Intervention,
    cancels: Intervention,
  }),
  clean: z.object({ share: Measure, of: z.number() }),
  timeToCompletion: z.object({ median: Measure, p90: Measure }),
  rework: z.object({
    stages: z.array(Named),
    rejectedOutputs: Measure,
    failedChecks: z.array(Named),
  }),
  /** How often a person was needed. These are absent from an older server. */
  hands: Intervention.optional(),
  handKinds: z.array(Named).optional(),
  changesOfMind: Intervention.optional(),
  mindKinds: z.array(Named).optional(),
  workBetweenInterrupts: z.object({ mean: Measure }).optional(),
});

/** The numbers of the tasks that ended on one UTC day. */
const Day = z.object({
  day: z.string(),
  tasks: z.number(),
  /** Absent from an older server, as the share is. */
  hands: z.number().optional(),
  /** The share done autonomously over the seven days that end with it. */
  cleanWeek: z.number().nullable().optional(),
});

const TaskCount = z.object({ count: z.number(), tasks: z.array(z.string()) });

/** The reviews at high risk: what they ran on, and the factory's rules that made tasks high. */
const HighRisk = z.object({
  escalated: TaskCount,
  escalationMissing: TaskCount,
  reviews: TaskCount,
  rules: z.array(
    TaskCount.extend({ rule: z.number(), matched: z.array(z.string()) }),
  ),
  noRule: TaskCount,
});

const Numbers = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  range: z.object({
    /** A range this page does not know is shown by the server's own label. */
    kind: z.string(),
    label: z.string(),
    from: z.string(),
    to: z.string(),
    allTime: z.boolean().optional(),
  }),
  /** When the first and the last task of the factory finished, whatever the range. */
  finished: z.object({ first: z.string(), last: z.string() }).optional(),
  /** The next wider range that has a task in it, for a range that has none. */
  wider: z
    .object({ kind: z.string(), label: z.string(), tasks: z.number() })
    .optional(),
  split: z.string(),
  /** Set when the factory's state cannot be read: why. */
  unreadable: z.object({ message: z.string() }).optional(),
  tasks: z.number(),
  finishedEver: z.number(),
  total: Group,
  groups: z.array(Group),
  denials: z.array(Named),
  /** Absent from an older server. */
  highRisk: HighRisk.optional(),
  /** A point for each day of the range. Absent from an older server. */
  days: z.array(Day).optional(),
  /** What each number means, by its id, in the server's words. */
  definitions: z.record(z.string(), z.string()),
  /** The workers the numbers can be narrowed to. Absent from a server that cannot narrow them. */
  workers: z.array(z.string()).optional(),
  /** The automations they can be narrowed to, in the same way. */
  automations: z.array(z.string()).optional(),
  /** The period before the range. Absent for all time, and from a server that does not say it. */
  previous: z
    .object({
      from: z.string(),
      to: z.string(),
      tasks: z.number(),
      total: Group,
      denials: z.array(Named),
      days: z.array(Day).optional(),
    })
    .optional(),
});

export type NumbersData = z.infer<typeof Numbers>;
export type GroupData = z.infer<typeof Group>;
export type MeasureData = z.infer<typeof Measure>;
export type DayData = z.infer<typeof Day>;
export type NamedData = z.infer<typeof Named>;

/** The server's answer as the page reads it; it throws on one that is of another form. */
const readNumbers = (answer: unknown): NumbersData => Numbers.parse(answer);

/** What the numbers are narrowed by, in the address they are asked for at; what is empty is not. */
export function narrow(
  query: URLSearchParams,
  asked: { readonly automation: string; readonly worker: string },
) {
  if (asked.automation !== "") query.set("automation", asked.automation);
  if (asked.worker !== "") query.set("worker", asked.worker);
}

/** What the reader chose that the server is asked for. */
export interface Asked {
  readonly range: string;
  readonly split: string;
  /** Empty for the tasks of every automation and those of none. */
  readonly automation: string;
  /** Empty for the tasks of every worker; it is then left out of the address. */
  readonly worker: string;
}

/** Where the numbers of a factory are asked for. */
export function numbersPath(factory: string, asked: Asked) {
  const { range, split } = asked;
  const query = new URLSearchParams({ factory, range, split });
  narrow(query, asked);
  return `/api/numbers?${query.toString()}`;
}

export const metricsQuery = (ask: Ask, factory: string, asked: Asked) => {
  const path = numbersPath(factory, asked);
  return queryOptions({
    queryKey: ["metrics", path],
    queryFn: async () => {
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return readNumbers(await reply.json());
    },
    // A task counts when it has finished, which a change of its factory's tasks says.
    meta: { follows: [{ factory, kind: "tasks" as const }] },
  });
};
