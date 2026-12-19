/**
 * The task page's responses, parsed where they enter the page. Each schema produces the API's
 * own type, so the compiler fails here when the two drift apart. The cost and gate schemas copy
 * the private ones of `data/schemas.ts`, which does not export them.
 */
import { z } from "zod";
import type {
  CostView,
  EventsPageResponse,
  EventView,
  GateView,
  RepositoryView,
  StageVisitView,
  TaskDetailView,
  TaskResponse,
  TaskStatus,
  TurnInProgressView,
} from "../../../../src/ui/web/api-types.ts";

const cost: z.ZodType<CostView> = z.object({
  usd: z.number().nullable(),
  reported: z.number(),
  notReported: z.number(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
});

const gate: z.ZodType<GateView> = z.object({
  factory: z.object({ id: z.string(), name: z.string() }),
  id: z.string(),
  taskId: z.string(),
  taskTitle: z.string(),
  stage: z.string(),
  gate: z.string(),
  question: z.string(),
  presented: z.string(),
  expectedOutputs: z.string(),
  answers: z.array(z.string()).exactOptional(),
  mode: z.enum(["requested", "completion"]),
  openedAt: z.string(),
  answerCommands: z.array(z.string()),
});

const status: z.ZodType<TaskStatus> = z.enum([
  "queued",
  "running",
  "waiting_gate",
  "completed",
  "failed",
  "cancelled",
]);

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
  cost,
  turns: z.number(),
});

const taskDetail: z.ZodType<TaskDetailView> = z.object({
  factory: z.object({ id: z.string(), name: z.string() }),
  id: z.string(),
  title: z.string(),
  status,
  stage: z.string().exactOptional(),
  createdAt: z.string(),
  statusSince: z.string().exactOptional(),
  finishedAt: z.string().exactOptional(),
  cost,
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
  openGates: z.array(gate),
  eventCount: z.number(),
  turnInProgress: turnInProgress.exactOptional(),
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
