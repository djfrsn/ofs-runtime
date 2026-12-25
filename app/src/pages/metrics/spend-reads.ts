/**
 * What the Spend and the Efficiency tabs read: the spend of one factory over a range
 * (`/api/spend`), in one answer for both. Every number is the server's (`src/numbers/`).
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { NamedPull } from "../../data/pulls.ts";
import type { Ask } from "../../data/reads.ts";
import { narrow } from "./reads.ts";

/**
 * A sum of what turns cost. What adapters reported and what the runtime estimated are two numbers
 * and are never added; a turn with neither is counted, never taken as zero.
 */
const Cost = z.object({
  usd: z.number().nullable(),
  reported: z.number(),
  estimatedUsd: z.number().nullable(),
  estimated: z.number(),
  notReported: z.number(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
});

/** Some tasks, what all their turns reported, and that for each of them. */
const TasksCost = z.object({
  tasks: z.array(z.string()),
  cost: Cost,
  each: z.number().nullable(),
});

const Merged = TasksCost.extend({
  perThousand: z.number().nullable(),
  agentMs: z.number().nullable(),
  agentMsEach: z.number().nullable(),
});

const Period = z.object({
  spend: Cost,
  scorers: z.object({ cost: Cost, tasks: z.array(z.string()) }),
  days: z.number(),
  dailyUsd: z.number().nullable(),
  completed: TasksCost,
  merged: Merged,
});

/** How long agents worked; a turn that recorded no time is counted, never taken as zero. */
const AgentTime = z.object({
  ms: z.number().nullable(),
  notRecorded: z.number(),
  /** The calendar days of the range on which a turn returned. */
  days: z.number(),
});

const Expensive = z.object({
  taskId: z.string(),
  title: z.string().optional(),
  name: z.string().optional(),
  ticket: z.string().optional(),
  status: z.string(),
  pullRequest: z
    .object({ number: z.number(), url: z.string().optional() })
    .optional(),
  /** The same with how it stands; absent from a server of a version that does not say. */
  pull: NamedPull,
  merged: z.boolean(),
  model: z.string().optional(),
  models: z.number(),
  cost: Cost,
});

const Spend = Period.extend({
  /** The server's clock when it answered. */
  now: z.string(),
  range: z.object({
    kind: z.string(),
    label: z.string(),
    from: z.string(),
    to: z.string(),
    allTime: z.boolean().optional(),
  }),
  workers: z.array(z.string()),
  /** Absent from a server that cannot narrow the spend to one automation's tasks. */
  automations: z.array(z.string()).optional(),
  /** Set when the factory's state cannot be read: why. */
  unreadable: z.object({ message: z.string() }).optional(),
  /** The period before the range. Absent for all time. */
  previous: Period.optional(),
  agentTime: AgentTime,
  weeks: z.array(
    z.object({
      from: z.string(),
      spend: Cost,
      merged: TasksCost,
      current: z.boolean(),
    }),
  ),
  byModel: z.array(z.object({ model: z.string().nullable(), cost: Cost })),
  rework: z.object({
    rounds: z.number(),
    tasks: z.array(z.string()),
    cost: Cost,
  }),
  byAutomation: z.array(
    z.object({ automation: z.string().nullable(), merged: TasksCost }),
  ),
  byWorker: z.array(
    z.object({
      worker: z.string(),
      tasks: z.array(z.string()),
      cost: Cost,
      each: z.number().nullable(),
    }),
  ),
  expensive: z.array(Expensive),
  /** What each number means, by its id, in the server's words. */
  definitions: z.record(z.string(), z.string()),
});

export type SpendData = z.infer<typeof Spend>;
export type PeriodData = z.infer<typeof Period>;
export type CostData = z.infer<typeof Cost>;
export type AgentTimeData = z.infer<typeof AgentTime>;
export type ExpensiveData = z.infer<typeof Expensive>;

/** What the reader chose that the server is asked for. */
export interface SpendAsked {
  readonly range: string;
  /** Empty for the tasks of every automation and those of none. */
  readonly automation: string;
  /** Empty for the tasks of every worker; it is then left out of the address. */
  readonly worker: string;
}

/** Where the spend of a factory is asked for. */
export function spendPath(factory: string, asked: SpendAsked) {
  const query = new URLSearchParams({ factory, range: asked.range });
  narrow(query, asked);
  return `/api/spend?${query.toString()}`;
}

export const spendQuery = (ask: Ask, factory: string, asked: SpendAsked) => {
  const path = spendPath(factory, asked);
  return queryOptions({
    queryKey: ["metrics-spend", path],
    queryFn: async () => {
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Spend.parse(await reply.json());
    },
    // A turn that returned and a task that finished both come with a change of the tasks.
    meta: { follows: [{ factory, kind: "tasks" as const }] },
  });
};
