/**
 * What the Dashboard reads: the answer the frame already has (`/api/overview`), with more of its
 * fields. So the two never disagree, and the page asks for nothing by itself.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { LooksFinishedList } from "../../data/near-match.ts";
import {
  type Ask,
  type OverviewAnswer,
  overviewAnswer,
} from "../../data/reads.ts";

const Factory = z.object({ id: z.string(), name: z.string() });

/** How a task was started; a kind this page does not know is read as none. */
const StartedBy = z
  .discriminatedUnion("kind", [
    z.object({ kind: z.literal("manual") }),
    z.object({
      kind: z.literal("trigger"),
      automation: z.string(),
      key: z.string(),
    }),
  ])
  .optional()
  .catch(undefined);

/** What each task that waits for a person has. */
const Task = z.object({
  factory: Factory,
  ticket: z.string().optional(),
  name: z.string().optional(),
  startedBy: StartedBy,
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
