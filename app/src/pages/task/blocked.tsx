/**
 * A gate the worker asked for itself, because it needs a decision (`GET /api/task/<id>/blocked`):
 * which of the open gates are. One the factory opens by itself is none, also where the worker asked
 * for it early. A server without the route, or one that does not answer it, is read
 * as naming none.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { useServices } from "../../shell/services.ts";
import type { OpenGateData, TaskData } from "./reads.ts";

const Answer = z.object({ gates: z.array(z.string()) });

const NONE: readonly string[] = [];

export const blockedPath = (id: string) =>
  `/api/task/${encodeURIComponent(id)}/blocked`;

const blockedQuery = (ask: Ask, factory: string, id: string) =>
  queryOptions({
    queryKey: ["task", id, "blocked"],
    queryFn: async () => {
      try {
        const reply = await ask(blockedPath(id));
        const read = Answer.safeParse(
          reply.ok ? await reply.json() : undefined,
        );
        return read.success ? read.data.gates : NONE;
      } catch {
        return NONE;
      }
    },
    retry: false,
    meta: { follows: [{ factory, kind: `task:${id}` }] },
  });

/** Whether the gate is a question of the worker of its stage. */
export function useAsked(task: TaskData, gate: OpenGateData): boolean {
  const { ask } = useServices();
  const { data = NONE } = useQuery(blockedQuery(ask, task.factory.id, task.id));
  return data.includes(gate.id);
}
