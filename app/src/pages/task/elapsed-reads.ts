/**
 * Where a task's time went, stretch by stretch, as the server recorded it: the answer of
 * `GET /api/task/<id>/elapsed` (`src/ui/server/api/elapsed-types.ts`). A server of an older version
 * has no such route: the page then shows no times of the stages and no Elapsed time.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { followsWork, readOr, under } from "./depth-reads.ts";

const Stretch = z.object({
  kind: z.enum([
    "checks",
    "commands",
    "thinking",
    "agent",
    "machine-wait",
    "forge-wait",
    "approval",
    "setup",
  ]),
  group: z.enum(["work", "waiting", "setup"]),
  start: z.string(),
  /** Absent on the last stretch of a task whose time goes on. */
  ms: z.number().optional(),
});

const Elapsed = z.object({
  now: z.string(),
  startedAt: z.string().optional(),
  running: z.boolean(),
  visits: z.array(
    z.object({
      /** Absent for the time before the first stage, which is the first entry when there is any. */
      stage: z.string().optional(),
      visit: z.number().optional(),
      attempts: z.array(
        z.object({ attempt: z.number(), stretches: z.array(Stretch) }),
      ),
    }),
  ),
});

export type ElapsedData = z.infer<typeof Elapsed>;
export type StretchData = z.infer<typeof Stretch>;

/** Null from a server that does not say it. What an agent does now changes it, as every event does. */
export const elapsedQuery = (ask: Ask, factory: string, task: string) =>
  queryOptions({
    queryKey: ["task", task, "elapsed"],
    queryFn: () => readOr(ask, under(task, "elapsed"), Elapsed),
    meta: followsWork(factory, task),
  });
