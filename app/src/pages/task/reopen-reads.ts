/**
 * What a message to a task that ended would do (`GET /api/task/<id>/reopen`): what runs again, or
 * that the task cannot be opened again. The server says why in the words of `ofs reopen`, which
 * name the task and the rule; the page says that it cannot be.
 */
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { useServices } from "../../shell/services.ts";
import { hasEnded } from "./act.tsx";
import { followsWork, readOr, under } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";

const Step = z.object({ name: z.string(), kind: z.enum(["stage", "gate"]) });

const Reopen = z.object({
  stage: z.string(),
  worker: z.string().optional(),
  runsAgain: z.array(Step),
  kept: z.object({
    branch: z.string().optional(),
    unlessMerged: z.boolean().optional(),
  }),
});
export type ReopenData = z.infer<typeof Reopen>;

const Answer = z.union([
  z.object({ reopen: Reopen }),
  z.object({
    refused: z.string(),
    /** It ends by itself, and no event of the task tells when. */
    forNow: z.boolean().optional(),
  }),
]);

export const reopenPath = (id: string) => under(id, "reopen");

/** How soon a refusal that is for now is asked again, as while the steps of the task's end run. */
const ASK_AGAIN_MS = 5000;

/** Undefined until the server has said; null where the task cannot be opened again. */
export function useReopen(
  task: TaskData,
  worker: string | undefined,
): ReopenData | null | undefined {
  const { ask } = useServices();
  const asked =
    worker === undefined ? "" : `?${new URLSearchParams({ worker })}`;
  const { data, isError } = useQuery({
    queryKey: ["task", task.id, "reopen", worker ?? ""],
    queryFn: () => readOr(ask, `${reopenPath(task.id)}${asked}`, Answer),
    // A cancelled task is retried: the runtime never opens it again.
    enabled: hasEnded(task) && task.status !== "cancelled",
    refetchInterval: ({ state }) =>
      state.data && "refused" in state.data && state.data.forNow === true
        ? ASK_AGAIN_MS
        : false,
    retry: false,
    meta: followsWork(task.factory.id, task.id),
  });
  if (data === undefined) return isError ? null : undefined;
  return data !== null && "reopen" in data ? data.reopen : null;
}
