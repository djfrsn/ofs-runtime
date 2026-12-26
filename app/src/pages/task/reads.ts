/**
 * What the page of one task reads: the task (`/api/task/<id>`), and the blueprint of its factory
 * (`/api/factory/<id>`), for the stages it has not reached and its path. A schema names only the
 * fields that are used here; a field a server of an older version does not give is optional.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import { Doing } from "../../data/doing-facts.ts";
import { Pause } from "../../data/held-words.ts";
import { NamedPull } from "../../data/pulls.ts";
import { StartedBy } from "../../data/start.ts";
import { Match } from "../../data/near-match.ts";
import type { Ask } from "../../data/reads.ts";
import { States } from "../../data/task-states.ts";
import { CALLED } from "../../data/title.ts";
import { Findings } from "./guarantee-reads.ts";
import { VisitWorker } from "./visit-worker-read.ts";

const Actor = z.object({ kind: z.string(), name: z.string(), via: z.string() });

export const Cost = z.object({
  usd: z.number().nullable(),
  estimatedUsd: z.number().nullable(),
  reported: z.number(),
  estimated: z.number(),
  notReported: z.number(),
  inputTokens: z.number().nullable().optional().catch(undefined),
  outputTokens: z.number().nullable().optional().catch(undefined),
});

/** The lines only one of the two has: how many, and the first of them, each with its sign. */
const NearMatch = Match.extend({
  title: z.string(),
  committedAt: z.string(),
  files: z.array(
    z.object({
      path: z.string(),
      repo: z.string().optional(),
      only: z.enum(["task", "target"]).optional(),
      taskLines: z.number(),
      onlyTask: z.array(z.string()),
      targetLines: z.number(),
      onlyTarget: z.array(z.string()),
    }),
  ),
  filesTotal: z.number(),
});

const NearMatchStep = Match.extend({
  kind: z.enum(["found", "refused"]),
  by: z.string().optional(),
  delegate: z.string().optional(),
  for: z.string().optional(),
  actor: Actor.optional(),
  note: z.string().optional(),
});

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
  /** What was asked; absent from a server that does not say it. */
  question: z.string().optional().catch(undefined),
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
      /** The event that keeps what it printed. */
      event: z.string().optional().catch(undefined),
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
  checks: z.array(
    z.object({
      name: z.string(),
      passed: z.boolean(),
      runs: z.number().optional().catch(undefined),
      failedBefore: z.boolean().optional().catch(undefined),
    }),
  ),
  cost: Cost,
  turns: z.number(),
  /** Those that began; an older server says only how many completed. */
  turnsBegun: z.number().optional().catch(undefined),
  /** An older server names the one worker of the visit and not those of it. */
  workers: z.array(VisitWorker).optional().catch(undefined),
  // A server that says them another way is read as one that does not say them.
  attempts: z.array(Attempt).optional().catch(undefined),
});

const Hold = z.object({
  kind: z.string(),
  message: z.string(),
  since: z.string().optional(),
  gateId: z.string().optional(),
  // One that is said another way is a hold with the server's words, as any other.
  pause: Pause.optional().catch(undefined),
});

/** A document attached to the task: the newest version of its name. */
const Document = z.object({
  name: z.string(),
  title: z.string(),
  kind: z.string(),
  size: z.number(),
  version: z.number(),
  by: z
    .object({
      kind: z.string(),
      stage: z.string().optional(),
      visit: z.number().optional(),
    })
    .optional()
    .catch(undefined),
  at: z.string(),
  actor: Actor.optional(),
});

export type DocumentData = z.infer<typeof Document>;

/** Something done to the task from outside; a kind this page does not know has a title of its own. */
const StepIn = z.object({
  kind: z.string(),
  at: z.string(),
  by: z.string(),
  delegate: z.string().optional(),
  for: z.string().optional(),
  actor: Actor.optional(),
  text: z.string().optional(),
  textCut: z.boolean().optional(),
  commit: z.string().optional(),
  repo: z.string().optional(),
  branch: z.string().optional(),
});

/** The summary a completed task ended with, as Markdown, and the stage that wrote it. */
const Summary = z.object({
  stage: z.string(),
  at: z.string(),
  text: z.string(),
});

/** One thing that slowed an agent down, in its own words. */
const Complaint = z.object({
  id: z.string(),
  stage: z.string().optional(),
  what: z.string(),
  how: z.string(),
  cost: z.string(),
});

/** The place of a queued task, from 1, and the task that goes first where that is another. */
const Queue = z.object({
  position: z.number(),
  of: z.number(),
  first: z.object({ id: z.string(), title: z.string(), ...CALLED }).optional(),
});

/** One round of a task that was opened again; an earlier one with the states it ended with. */
const Round = z.object({
  round: z.number(),
  startedAt: z.string(),
  reason: z.string().optional(),
  check: z.object({ name: z.string(), url: z.string().optional() }).optional(),
  end: z.enum(["completed", "failed", "cancelled"]).optional(),
  states: States,
});

export type RoundData = z.infer<typeof Round>;

const Task = z.object({
  factory: z.object({ id: z.string(), name: z.string() }),
  id: z.string(),
  ...CALLED,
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
  /** Of a task that waits to run again: what its command says it waits for. */
  waiting: z.string().optional(),
  finishedAt: z.string().optional(),
  /** What happens in it now, where the runtime records it. */
  doing: Doing,
  /** How far it is in the states of its factory. */
  states: States,
  /** Its worker asked for the gate it waits at. */
  blocked: z.literal(true).optional().catch(undefined),
  pull: NamedPull,
  cost: Cost,
  holds: z.array(Hold).optional(),
  /** What a stop of the task would cut now. */
  cuts: z
    .object({
      step: z.string(),
      stage: z.string().optional(),
      commandLost: z.literal(true).optional(),
    })
    .optional()
    .catch(undefined),
  factoryDigest: z.string().optional(),
  /** The factory's files as they are now, where the task runs on older ones. */
  factoryNow: z.string().optional(),
  resolved: z
    .object({
      commit: z.string().optional(),
      note: z.string(),
      repo: z.string().optional(),
      by: z.string(),
      delegate: z.string().optional(),
      for: z.string().optional(),
      at: z.string(),
      actor: Actor.optional(),
    })
    .optional(),
  // A server of an older version says none of these, and the page then shows no step-in.
  rounds: z.array(Round).optional().catch(undefined),
  stepIns: z.number().optional().catch(undefined),
  steppedIn: z.array(StepIn).optional().catch(undefined),
  finishedByHand: z
    .object({
      at: z.string(),
      commit: z.string().optional(),
      repo: z.string().optional(),
    })
    .optional()
    .catch(undefined),
  found: z
    .object({ branch: z.string(), signal: z.enum(["named", "no-change"]) })
    .optional()
    .catch(undefined),
  // The commit that waits for a yes or a no, the one a person confirmed, and what went before.
  nearMatch: NearMatch.optional().catch(undefined),
  confirmed: Match.optional().catch(undefined),
  nearMatchSteps: z.array(NearMatchStep).optional().catch(undefined),
  startedBy: StartedBy,
  // A server that does not say these leaves their places off the page.
  summary: Summary.optional().catch(undefined),
  complaints: z.array(Complaint).optional().catch(undefined),
  queue: Queue.optional().catch(undefined),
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
  /** When a runner was first at work on it since it was started or retried; an older server does not say. */
  runSince: z.string().optional(),
  durationMs: z.number(),
  /** How long its agent turns took together. A server of an older version does not say. */
  agentTime: z
    .object({ ms: z.number().nullable(), notRecorded: z.number() })
    .optional()
    .catch(undefined),
  visits: z.record(z.string(), z.number()),
  stageVisits: z.array(Visit),
  openGates: z.array(OpenGate),
  answeredGates: z.array(AnsweredGate).optional(),
  turnInProgress: z
    .object({
      /** `stage` for the work of a stage, and not a choice after it. */
      kind: z.string().optional(),
      /** The conversation it is of, with the task's prefix. */
      sessionKey: z.string().optional().catch(undefined),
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
  /** Of a task whose branch held nothing its base lacks: that base, and its commit. */
  nothingDelivered: z
    .object({ base: z.string(), commit: z.string(), at: z.string() })
    .optional()
    .catch(undefined),
  /** The branch it took, the one it lands in, and what an agent chose; an older server does not say. */
  branches: z
    .object({
      from: z.string().optional(),
      landsIn: z.string().optional(),
      choice: z
        .object({
          use: z.string(),
          why: z.string().optional(),
          problem: z.string().optional(),
        })
        .optional(),
    })
    .optional()
    .catch(undefined),
  documents: z.array(Document).optional().catch(undefined),
  /** What a command stage listed and could not attach, and why. */
  documentsLeftOut: z
    .array(
      z.object({ stage: z.string(), path: z.string(), reason: z.string() }),
    )
    .optional()
    .catch(undefined),
  findings: Findings.optional().catch(undefined),
  runtimeAlive: z.boolean(),
});

const TaskAnswer = z.object({ now: z.string(), task: Task });

export type TaskData = z.infer<typeof Task>;
export type StepInData = z.infer<typeof StepIn>;
export type NearMatchData = z.infer<typeof NearMatch>;
export type NearMatchStepData = z.infer<typeof NearMatchStep>;
export type ResolvedData = NonNullable<TaskData["resolved"]>;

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

/** A worker of the factory, with the icon the server chose for it. */
const MapWorker = z.object({
  id: z.string(),
  icon: z
    .object({ name: z.string(), picture: z.string().optional() })
    .optional()
    .catch(undefined),
});

const MapAnswer = z.object({
  blueprint: Blueprint.optional(),
  workers: z.array(MapWorker).optional().catch(undefined),
});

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

/** The factory of a task as its files are now: its blueprint and its workers, read as one. */
const mapQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["task", "blueprint", factory],
    queryFn: async () => {
      const reply = await ask(`/api/factory/${encodeURIComponent(factory)}`);
      if (!reply.ok) return null;
      const read = MapAnswer.safeParse(await reply.json());
      return read.success ? read.data : null;
    },
    retry: false,
  });

type MapRead = z.infer<typeof MapAnswer> | null;

const blueprintIn = (map: MapRead) => map?.blueprint ?? null;
const workersIn = (map: MapRead) => map?.workers;

/**
 * The blueprint of the task's factory as its files are now; null where it cannot be read or does
 * not validate, and then the page has no path and no stage that is not started. A task's events do
 * not change it.
 */
export const blueprintQuery = (ask: Ask, factory: string) => ({
  ...mapQuery(ask, factory),
  select: blueprintIn,
});

/** The workers of the task's factory; undefined from a server that does not name them. */
export const mapWorkersQuery = (ask: Ask, factory: string) => ({
  ...mapQuery(ask, factory),
  select: workersIn,
});
