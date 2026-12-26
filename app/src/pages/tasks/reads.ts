/**
 * What the Tasks page reads: the tasks of one factory (`/api/tasks?factory=<id>`), or of every
 * factory whose state can be read (`/api/tasks`), all of them in one answer. The page counts, narrows and orders them itself, so a tab or a filter asks for nothing.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { Pause } from "../../data/held-words.ts";
import { StartedBy } from "../../data/start.ts";
import { NamedPull } from "../../data/pulls.ts";
import { Doing } from "../../data/doing-facts.ts";
import { Match } from "../../data/near-match.ts";
import type { Ask } from "../../data/reads.ts";
import { States } from "../../data/task-states.ts";
import { CALLED } from "../../data/title.ts";

const Cost = z.object({
  usd: z.number().nullable(),
  estimatedUsd: z.number().nullable(),
  /** Turns with a cost that was reported, that was estimated, and with neither. */
  reported: z.number(),
  estimated: z.number(),
  notReported: z.number(),
});

const Task = z.object({
  factory: z.object({ id: z.string(), name: z.string() }),
  id: z.string(),
  ...CALLED,
  /** The first line of its request. */
  title: z.string(),
  /** A status this page does not know is shown by its own word. */
  status: z.string(),
  stage: z.string().optional(),
  createdAt: z.string(),
  /** Since when it is in its status. */
  statusSince: z.string().optional(),
  /** What it waits for, in the words of its command or of the machine's work pool. */
  waiting: z.string().optional(),
  retryDueAt: z.string().optional(),
  finishedAt: z.string().optional(),
  cost: Cost,
  rework: z.number(),
  holds: z
    .array(
      z.object({
        kind: z.string(),
        message: z.string(),
        pause: Pause.optional().catch(undefined),
      }),
    )
    .optional(),
  resolved: z
    .object({
      commit: z.string().optional(),
      note: z.string(),
      by: z.string(),
      delegate: z.string().optional(),
      for: z.string().optional(),
      actor: z.object({ kind: z.string(), name: z.string() }).optional(),
    })
    .optional(),
  // A server of an older version says neither.
  stepIns: z.number().optional().catch(undefined),
  /** A person landed its work, whatever its status. */
  finishedByHand: z
    .object({ at: z.string().optional(), commit: z.string().optional() })
    .optional()
    .catch(undefined),
  /** A commit that seems to hold its work, which nobody has answered for yet. */
  looksFinished: Match.optional().catch(undefined),
  // Absent where the server is of a version that does not say.
  startedBy: StartedBy,
  failureReason: z.string().optional(),
  pull: NamedPull,
  /** Its worker stopped to ask for a decision that nobody has given yet. */
  blocked: z.literal(true).optional().catch(undefined),
  /** What happens in it now, where the runtime records it. */
  doing: Doing,
  /** How far it is in the states of its factory. */
  states: States,
  /** What the last run of its application's guarantees found. */
  guarantees: z
    .object({ kept: z.number(), broken: z.number(), error: z.number() })
    .optional()
    .catch(undefined),
});

const Tasks = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  tasks: z.array(Task),
  factories: z.array(z.object({ id: z.string(), name: z.string() })),
  /** Every stage a listed task stands at or stood at last. */
  stages: z.array(z.string()),
  runtimeAlive: z.boolean(),
  definitions: z.object({ rework: z.string() }),
});

export type TasksData = z.infer<typeof Tasks>;
export type TaskData = z.infer<typeof Task>;
export type CostData = z.infer<typeof Cost>;

/** The server's answer as the page reads it; it throws on one that is of another form. */
export const readTasks = (answer: unknown): TasksData => Tasks.parse(answer);

/** Where the tasks of a factory are asked for; without one, those of every factory. */
export const tasksPath = (factory?: string) =>
  factory === undefined
    ? "/api/tasks"
    : `/api/tasks?factory=${encodeURIComponent(factory)}`;

export const tasksQuery = (ask: Ask, factory: string | undefined) =>
  queryOptions({
    queryKey: ["tasks", factory ?? "*"],
    queryFn: async () => {
      const path = tasksPath(factory);
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return readTasks(await reply.json());
    },
    // A gate that opens or is answered changes the state of its task.
    meta: {
      follows: [
        { factory: factory ?? "*", kind: "tasks" },
        { factory: factory ?? "*", kind: "gates" },
      ],
    },
  });
