/**
 * What the Dashboard reads: the answer the frame already has (`/api/overview`), with more of its
 * fields, so the two never disagree.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { StartedBy } from "../../data/start.ts";
import { NamedPull } from "../../data/pulls.ts";
import { LooksFinishedList } from "../../data/near-match.ts";
import {
  type Ask,
  type OverviewAnswer,
  overviewAnswer,
} from "../../data/reads.ts";
import { CALLED } from "../../data/title.ts";

const Factory = z.object({ id: z.string(), name: z.string() });

/** What each task that waits for a person has. */
const Task = z.object({
  factory: Factory,
  ...CALLED,
  startedBy: StartedBy,
  pull: NamedPull,
});

const Cost = z.object({
  usd: z.number().nullable(),
  estimatedUsd: z.number().nullable(),
  /** Turns with a cost that was reported, that was estimated, and with neither. */
  reported: z.number(),
  estimated: z.number(),
  notReported: z.number(),
});

const Card = Factory.extend({
  counts: z.object({
    queued: z.number(),
    running: z.number(),
    waiting_gate: z.number(),
    waiting_retry: z.number(),
    completed: z.number(),
    failed: z.number(),
    cancelled: z.number(),
  }),
  /** The tasks as the Tasks page lists them, by state; those of two states of one tab by id. */
  listed: z
    .object({
      waiting: z.array(z.string()),
      answered: z.array(z.string()),
      running: z.array(z.string()),
      // Under way when their runner stopped. Absent from a server that counts them as running.
      paused: z.array(z.string()).optional(),
      retrying: z.array(z.string()),
      // Which usage limits tasks wait for, in words. Absent from a server that knows of none.
      limits: z.array(z.string()).optional(),
      queued: z.number(),
      // Absent from a server that counts them among those that wait.
      blocked: z.number().optional(),
      held: z.number(),
      failed: z.number(),
    })
    .optional(),
  openGates: z.number(),
  cost: z.object({ today: Cost, week: Cost }),
  // Absent where the server does not know, or is of a version that does not say.
  repositories: z.array(z.string()).optional(),
  completedWeek: z.number().optional(),
  thingsToFix: z.number().optional(),
  fileErrors: z.number().optional(),
  lastTaskAt: z.string().optional(),
});

const Dashboard = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  machine: z.object({
    slotsUsed: z.number(),
    limit: z.number(),
    runtimeAlive: z.boolean(),
  }),
  queued: z.number(),
  gates: z.array(
    Task.extend({
      id: z.string(),
      taskId: z.string(),
      taskTitle: z.string(),
      stage: z.string(),
      gate: z.string(),
      question: z.string(),
      openedAt: z.string(),
    }),
  ),
  failed: z.array(
    Task.extend({
      id: z.string(),
      title: z.string(),
      failureReason: z.string().optional(),
      since: z.string().optional(),
      stage: z.string().optional(),
      /** A person finished it by hand (`ofs resolve`): it is failed still, and waits on nobody. */
      resolved: z.object({}).optional(),
    }),
  ),
  held: z
    .array(
      Task.extend({
        id: z.string(),
        title: z.string(),
        kind: z.string(),
        message: z.string(),
        since: z.string().optional(),
        stage: z.string().optional(),
      }),
    )
    .optional(),
  /** Failed and cancelled tasks whose work seems to have landed: a person says whether it did. */
  looksFinished: LooksFinishedList,
  factories: z.array(Card),
  problems: z.array(Factory.extend({ message: z.string() })),
});

export type DashboardData = z.infer<typeof Dashboard>;
export type CardData = z.infer<typeof Card>;
export type CostData = z.infer<typeof Cost>;

const select = (answer: OverviewAnswer) => Dashboard.parse(answer);

export const dashboardQuery = (ask: Ask) =>
  queryOptions({ ...overviewAnswer(ask), select });

/**
 * Whether several factories are registered. One that cannot run or cannot be shown is one of them:
 * the page says which it is, and what is of which factory.
 */
export const isSeveral = ({ factories, problems }: DashboardData) =>
  factories.length + problems.length > 1;
