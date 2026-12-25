/**
 * The stages a task goes through from where it is when nothing goes wrong
 * (`GET /api/task/<id>/steps-ahead`, `src/ui/server/api/steps-ahead-types.ts`), for its path. A
 * server that has no such route, or does not answer it, is read as one that knows none: the path
 * then ends where the task is.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { useServices } from "../../shell/services.ts";
import type { TaskData } from "./reads.ts";

const StepsAhead = z.object({
  steps: z.array(
    z.object({
      stage: z.string(),
      within: z.array(z.string()).optional().catch(undefined),
    }),
  ),
});

export type StepsAheadData = z.infer<typeof StepsAhead>;

export const NO_STEPS: StepsAheadData = { steps: [] };

/** The steps ahead of the task. Every event of the task makes this stale. */
export const stepsAheadQuery = (ask: Ask, factory: string, id: string) =>
  queryOptions({
    queryKey: ["task", id, "steps-ahead"],
    queryFn: async () => {
      try {
        const reply = await ask(
          `/api/task/${encodeURIComponent(id)}/steps-ahead`,
        );
        if (!reply.ok) return NO_STEPS;
        return StepsAhead.safeParse(await reply.json()).data ?? NO_STEPS;
      } catch {
        return NO_STEPS;
      }
    },
    retry: false,
    meta: { follows: [{ factory, kind: `task:${id}` }] },
  });

/** The steps ahead of the task on the page, once the server has said; none until then. */
export function useStepsAhead(task: TaskData): StepsAheadData {
  const { ask } = useServices();
  return (
    useQuery(stepsAheadQuery(ask, task.factory.id, task.id)).data ?? NO_STEPS
  );
}
