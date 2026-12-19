/**
 * The task list's response (`GET /api/tasks`), parsed where it enters the page. Declared as the
 * server's own type, so the compiler fails here when the two drift apart.
 */
import { z } from "zod";
import type {
  CostView,
  FactoryRefView,
  TaskRowView,
  TasksResponse,
} from "../../../../src/ui/web/api-types.ts";

const factoryRef: z.ZodType<FactoryRefView> = z.object({
  id: z.string(),
  name: z.string(),
});

const cost: z.ZodType<CostView> = z.object({
  usd: z.number().nullable(),
  reported: z.number(),
  notReported: z.number(),
  inputTokens: z.number().nullable(),
  outputTokens: z.number().nullable(),
});

const taskRow: z.ZodType<TaskRowView> = z.object({
  factory: factoryRef,
  id: z.string(),
  title: z.string(),
  status: z.enum([
    "queued",
    "running",
    "waiting_gate",
    "completed",
    "failed",
    "cancelled",
  ]),
  stage: z.string().exactOptional(),
  createdAt: z.string(),
  statusSince: z.string().exactOptional(),
  finishedAt: z.string().exactOptional(),
  cost,
  rework: z.number(),
});

export const tasksSchema: z.ZodType<TasksResponse> = z.object({
  now: z.string(),
  tasks: z.array(taskRow),
  factories: z.array(factoryRef),
  stages: z.array(z.string()),
  runtimeAlive: z.boolean(),
  definitions: z.object({ rework: z.string() }),
});
