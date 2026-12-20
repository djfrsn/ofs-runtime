/**
 * The task list's response (`GET /api/tasks`), parsed where it enters the page. Composed of the
 * shared schemas and declared as the server's own type, so the compiler fails here when the two
 * drift apart.
 */
import { z } from "zod";
import type {
  TaskRowView,
  TasksResponse,
} from "../../../../src/ui/server/api-types.ts";
import {
  costSchema,
  factoryRefSchema,
  slotWaitSchema,
  taskStatusSchema,
} from "../../data/schemas.ts";

const taskRow: z.ZodType<TaskRowView> = z.object({
  factory: factoryRefSchema,
  id: z.string(),
  title: z.string(),
  status: taskStatusSchema,
  stage: z.string().exactOptional(),
  createdAt: z.string(),
  statusSince: z.string().exactOptional(),
  retryDueAt: z.string().exactOptional(),
  finishedAt: z.string().exactOptional(),
  cost: costSchema,
  rework: z.number(),
  waitingForSlot: slotWaitSchema.exactOptional(),
});

export const tasksSchema: z.ZodType<TasksResponse> = z.object({
  now: z.string(),
  tasks: z.array(taskRow),
  factories: z.array(factoryRefSchema),
  stages: z.array(z.string()),
  runtimeAlive: z.boolean(),
  definitions: z.object({ rework: z.string() }),
});
