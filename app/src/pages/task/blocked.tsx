/**
 * A gate the worker asked for itself, because it needs a decision (`GET /api/task/<id>/blocked`):
 * which of the open gates are, and the card that says who asks and what, over the form that answers
 * it. A server without the route, or one that does not answer it, is read as naming none: the
 * question then stands on the gate's own card.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { BlockedCard } from "../../kit/thread-cards.tsx";
import { useServices } from "../../shell/services.ts";
import type { OpenGateData, TaskData } from "./reads.ts";
import { saidOf } from "./thread-read.ts";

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

/** Whether the worker of the gate's stage asked for it. */
export function useAsked(task: TaskData, gate: OpenGateData): boolean {
  const { ask } = useServices();
  const { data = NONE } = useQuery(blockedQuery(ask, task.factory.id, task.id));
  return data.includes(gate.id);
}

/** Who needs the decision, and what it asks. What it changed so far is in no record yet. */
export const NeedsDecision = (props: {
  readonly worker: string | undefined;
  readonly gate: OpenGateData;
}) => (
  <BlockedCard
    worker={props.worker ?? "The worker"}
    reason={saidOf(props.gate.question)}
    assumptions={[]}
    changed={[]}
  />
);
