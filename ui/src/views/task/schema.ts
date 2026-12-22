/**
 * The task page's responses, parsed where they enter the page. Each schema produces the API's
 * own type, so the compiler fails here when the two drift apart. The factory, cost, gate and
 * status come from `data/schemas.ts`.
 */
import { z } from "zod";
import type {
  EventsPageResponse,
  EventView,
  RepositoryView,
  StageVisitView,
  TaskDeliveryView,
  TaskDetailView,
  TaskDocumentView,
  TaskResponse,
  TurnInProgressView,
} from "../../../../src/ui/server/api-types.ts";
import {
  costSchema,
  factoryRefSchema,
  gateSchema,
  taskStatusSchema,
} from "../../data/schemas.ts";

const repository: z.ZodType<RepositoryView> = z.object({
  repository: z.string(),
  branch: z.string(),
  path: z.string(),
  present: z.boolean(),
  baseCommit: z.string(),
  headCommit: z.string().exactOptional(),
});

const turnInProgress: z.ZodType<TurnInProgressView> = z.object({
  kind: z.string(),
  sessionKey: z.string(),
  attempt: z.number(),
  visit: z.number().exactOptional(),
  stage: z.string().exactOptional(),
  worker: z.string().exactOptional(),
  adapter: z.string().exactOptional(),
  model: z.string().exactOptional(),
  startedAt: z.string(),
  runtimeAlive: z.boolean(),
});

const stageVisit: z.ZodType<StageVisitView> = z.object({
  stage: z.string(),
  visit: z.number(),
  eventId: z.string().exactOptional(),
  startedAt: z.string(),
  endedAt: z.string().exactOptional(),
  worker: z.string().exactOptional(),
  adapter: z.string().exactOptional(),
  model: z.string().exactOptional(),
  reviewer: z
    .object({
      adapter: z.string(),
      model: z.string(),
      role: z.string().exactOptional(),
      independence: z.string().exactOptional(),
      escalated: z.boolean().exactOptional(),
    })
    .exactOptional(),
  reviewSkipped: z.string().exactOptional(),
  checks: z.array(
    z.object({
      name: z.string(),
      passed: z.boolean(),
      runs: z.number(),
      failedBefore: z.boolean(),
    }),
  ),
  cost: costSchema,
  turns: z.number(),
});

const delivery: z.ZodType<TaskDeliveryView> = z.object({
  url: z.string(),
  number: z.number(),
  base: z.string(),
  head: z.string(),
  draft: z.boolean(),
  action: z.string(),
});

const document: z.ZodType<TaskDocumentView> = z.object({
  name: z.string(),
  title: z.string(),
  kind: z.string(),
  size: z.number(),
  version: z.number(),
  by: z.union([
    z.object({ kind: z.literal("person") }),
    z.object({
      kind: z.literal("stage"),
      stage: z.string(),
      visit: z.number(),
    }),
  ]),
  at: z.string(),
});

const taskDetail: z.ZodType<TaskDetailView> = z.object({
  factory: factoryRefSchema,
  id: z.string(),
  ticket: z.string().exactOptional(),
  title: z.string(),
  status: taskStatusSchema,
  stage: z.string().exactOptional(),
  createdAt: z.string(),
  statusSince: z.string().exactOptional(),
  retryDueAt: z.string().exactOptional(),
  finishedAt: z.string().exactOptional(),
  cost: costSchema,
  rework: z.number(),
  request: z.string(),
  failureReason: z.string().exactOptional(),
  position: z.object({
    scopes: z.array(z.string()),
    phase: z.string(),
    stage: z.string().exactOptional(),
  }),
  workspace: z.string(),
  repositories: z.array(repository),
  durationMs: z.number(),
  visits: z.record(z.string(), z.number()),
  stageVisits: z.array(stageVisit),
  openGates: z.array(gateSchema),
  finallyProblems: z.array(
    z.object({
      name: z.string(),
      end: z.string(),
      result: z.string(),
      exitCode: z.number().nullable().exactOptional(),
      reason: z.string().exactOptional(),
    }),
  ),
  eventCount: z.number(),
  documents: z.array(document),
  turnInProgress: turnInProgress.exactOptional(),
  delivery: delivery.exactOptional(),
  runtimeAlive: z.boolean(),
});

export const taskResponseSchema: z.ZodType<TaskResponse> = z.object({
  now: z.string(),
  task: taskDetail,
});

/**
 * An event as the server sends it. Loose: every field the page does not name is kept, so an
 * event of a type this page does not know is shown whole, as stored.
 */
const event: z.ZodType<EventView> = z.looseObject({
  schemaVersion: z.unknown().exactOptional(),
  id: z.string(),
  seq: z.number(),
  time: z.string().exactOptional(),
  taskId: z.string().exactOptional(),
  runId: z.string().exactOptional(),
  stage: z.string().exactOptional(),
  worker: z.string().exactOptional(),
  adapter: z.string().exactOptional(),
  model: z.string().exactOptional(),
  reasoning: z
    .object({ level: z.string(), source: z.string() })
    .exactOptional(),
  type: z.string(),
  payload: z.unknown().exactOptional(),
});

export const eventsPageSchema: z.ZodType<EventsPageResponse> = z.object({
  events: z.array(event),
  next: z.number(),
  done: z.boolean(),
  total: z.number(),
});

/** `/api/task/<id>/event/<event-id>`: one event exactly as stored, for the JSON view. */
export const rawEventSchema = z.object({ seq: z.number(), event: z.unknown() });
