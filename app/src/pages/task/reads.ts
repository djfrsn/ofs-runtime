/**
 * What the page of one task reads: the task (`/api/task/<id>`), and the blueprint of its factory
 * (`/api/factory/<id>`), for the stages it has not reached and its path. A schema names only the
 * fields that are used here; a field a server of an older version does not give is optional.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";

const Actor = z.object({ kind: z.string(), name: z.string(), via: z.string() });

const Cost = z.object({
  usd: z.number().nullable(),
  estimatedUsd: z.number().nullable(),
  reported: z.number(),
  estimated: z.number(),
  notReported: z.number(),
});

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

const OpenGate = z.object({
  id: z.string(),
  stage: z.string(),
  gate: z.string(),
  question: z.string(),
  presented: z.string(),
  answers: z.array(z.string()).optional(),
  openedAt: z.string(),
  answerCommands: z.array(z.string()),
  note: z
    .object({
      by: z.string(),
      delegate: z.string().optional(),
      text: z.string(),
      at: z.string(),
      stale: z.boolean(),
    })
    .optional(),
});

const AnsweredGate = z.object({
  id: z.string(),
  stage: z.string(),
  gate: z.string(),
  openedAt: z.string(),
  answeredAt: z.string().optional(),
  choice: z.string().optional(),
  text: z.string().optional(),
  answerer: z.string().optional(),
  actor: Actor.optional(),
});

/** One attempt of a visit; a way of ending this page does not know is read as none. */
const Attempt = z.object({
  attempt: z.number(),
  startedAt: z.string(),
  endedAt: z.string().optional(),
  outcome: z
    .enum(["accepted", "check-failed", "rejected", "cut"])
    .optional()
    .catch(undefined),
  reason: z.string().optional(),
  check: z
    .object({
      name: z.string(),
      command: z.string(),
      exitCode: z.number().nullable(),
      timedOut: z.boolean(),
    })
    .optional(),
  cut: z
    .object({
      limit: z.string(),
      limitSeconds: z.number(),
      lastActivity: z.string().optional(),
    })
    .optional(),
  summary: z.string().optional(),
});

const Visit = z.object({
  stage: z.string(),
  visit: z.number(),
  startedAt: z.string(),
  endedAt: z.string().optional(),
  worker: z.string().optional(),
  adapter: z.string().optional(),
  model: z.string().optional(),
  reviewer: z.object({ adapter: z.string(), model: z.string() }).optional(),
  reviewSkipped: z.string().optional(),
  checks: z.array(z.object({ name: z.string(), passed: z.boolean() })),
  cost: Cost,
  turns: z.number(),
  // A server that says them another way is read as one that does not say them.
  attempts: z.array(Attempt).optional().catch(undefined),
});

const Hold = z.object({
  kind: z.string(),
  message: z.string(),
  gateId: z.string().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

/** One acceptance criterion: its id, which names it for the whole task, and its words. */
const Criterion = z.object({ id: z.string(), text: z.string() });

const Task = z.object({
  factory: z.object({ id: z.string(), name: z.string() }),
  id: z.string(),
  ticket: z.string().optional(),
  name: z.string().optional(),
  title: z.string(),
  status: z.enum([
    "queued",
    "running",
    "waiting_gate",
    "waiting_retry",
    "completed",
    "failed",
    "cancelled",
  ]),
  stage: z.string().optional(),
  createdAt: z.string(),
  statusSince: z.string().optional(),
  retryDueAt: z.string().optional(),
  finishedAt: z.string().optional(),
  cost: Cost,
  holds: z.array(Hold).optional(),
  factoryDigest: z.string().optional(),
  resolved: z
    .object({
      commit: z.string().optional(),
      note: z.string(),
      by: z.string(),
      at: z.string(),
      actor: Actor.optional(),
    })
    .optional(),
  createdBy: Actor.optional(),
  startedBy: StartedBy,
  request: z.string(),
  failureReason: z.string().optional(),
  position: z.object({
    scopes: z.array(z.string()),
    stage: z.string().optional(),
  }),
  repositories: z.array(
    z.object({
      repository: z.string(),
      branch: z.string(),
      headCommit: z.string().optional(),
    }),
  ),
  durationMs: z.number(),
  visits: z.record(z.string(), z.number()),
  stageVisits: z.array(Visit),
  openGates: z.array(OpenGate),
  answeredGates: z.array(AnsweredGate).optional(),
  turnInProgress: z
    .object({
      attempt: z.number(),
      stage: z.string().optional(),
      worker: z.string().optional(),
      model: z.string().optional(),
      startedAt: z.string(),
      runtimeAlive: z.boolean(),
    })
    .optional(),
  delivery: z
    .object({ url: z.string(), number: z.number(), draft: z.boolean() })
    .optional(),
  runtimeAlive: z.boolean(),
  // The acceptance criteria: the list in force, and what happened to each one the task has had,
  // which is there once an answer changed them. A server that says neither, or says them in a way
  // this page does not know, leaves the page without the card.
  criteria: z.array(Criterion).optional().catch(undefined),
  criteriaHistory: z
    .array(Criterion.extend({ removed: z.boolean() }))
    .optional()
    .catch(undefined),
});

const TaskAnswer = z.object({ now: z.string(), task: Task });

export type TaskData = z.infer<typeof Task>;

/**
 * The criteria in force, each with the id it keeps for the whole task; none where none are said.
 * The list in force is the one the record goes by; the history gives it where the list is absent.
 */
export const criteriaOf = (task: TaskData) =>
  task.criteria ??
  task.criteriaHistory?.filter(({ removed }) => !removed) ??
  [];

/**
 * How often a visit of a stage may be tried. The factory's `maxAttempts` counts the times a worker
 * is asked again, so there is one attempt more than it says.
 */
export const attemptsAllowed = (maxAttempts: number) => maxAttempts + 1;

/** The server's answer about a task, read as this page reads it. */
export const readTaskAnswer = (answer: unknown) => TaskAnswer.parse(answer);
export type VisitData = z.infer<typeof Visit>;
export type AttemptData = z.infer<typeof Attempt>;
export type OpenGateData = z.infer<typeof OpenGate>;
export type AnsweredGateData = z.infer<typeof AnsweredGate>;
export type HoldData = z.infer<typeof Hold>;
export type CostData = z.infer<typeof Cost>;

const Stage = z.object({
  name: z.string(),
  description: z.string().optional(),
  worker: z.string().optional(),
  model: z.string().optional(),
  kind: z.enum(["leaf", "scope"]),
  maxVisits: z.number(),
  maxAttempts: z.number(),
  gates: z.array(z.object({ name: z.string() })),
});

const Blueprint = z.object({
  scopes: z.array(
    z.object({
      name: z.string(),
      stages: z.array(z.string()),
      start: z
        .array(z.object({ to: z.string() }))
        .optional()
        .catch(undefined),
    }),
  ),
  stages: z.array(Stage),
});

const MapAnswer = z.object({ blueprint: Blueprint.optional() });

export type BlueprintData = z.infer<typeof Blueprint>;
/** Of the map's answer, what this page reads. */
export type MapData = z.input<typeof MapAnswer>;

/** Null when the server has no such task, or says that nothing can have such a name. */
async function readTask(ask: Ask, id: string) {
  const reply = await ask(`/api/task/${encodeURIComponent(id)}`);
  if (reply.status === 404 || reply.status === 400) return null;
  if (!reply.ok) throw new Error(`the task answered ${reply.status}`);
  return readTaskAnswer(await reply.json());
}

/** One task, as it is now. Every event of it makes this stale. */
export const taskQuery = (ask: Ask, factory: string, id: string) =>
  queryOptions({
    queryKey: ["task", id],
    queryFn: () => readTask(ask, id),
    meta: {
      follows: [{ factory, kind: `task:${id}` }],
    },
  });

/**
 * The blueprint of the task's factory as its files are now; null where it cannot be read or does
 * not validate, and then the page has no path and no stage that is not started. A task's events do
 * not change it.
 */
export const blueprintQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["blueprint", factory],
    queryFn: async () => {
      const reply = await ask(`/api/factory/${encodeURIComponent(factory)}`);
      if (!reply.ok) return null;
      const read = MapAnswer.safeParse(await reply.json());
      return read.success ? (read.data.blueprint ?? null) : null;
    },
    retry: false,
  });
