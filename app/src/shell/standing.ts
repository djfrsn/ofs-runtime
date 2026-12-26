/**
 * The state of a task in words, kept current while it is looked at: as the answer the page has says
 * it, and of an open task as the server says it now. A turn writes nothing to the log before it
 * ends, and no message tells of the machine's work pool, so what happens now is asked for again.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { nowWords } from "../data/doing.ts";
import { Doing, type StandingTask } from "../data/doing-facts.ts";
import type { Ask } from "../data/reads.ts";
import type { NowWords } from "../kit/now.tsx";
import { useClockTime } from "./clock.ts";
import { useServices } from "./services.ts";

const Now = z.object({
  /** The server's clock when it answered. */
  now: z.string(),
  status: z.string(),
  statusSince: z.string().optional(),
  doing: Doing,
});

/** Until it is asked for again without a message: what the pool does is told by none. */
const AGAIN_MS = 10_000;

const nowQuery = (ask: Ask, factory: string, task: string) =>
  queryOptions({
    queryKey: ["now", factory, task],
    queryFn: async () => {
      const path = `/api/task/${encodeURIComponent(task)}/now`;
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Now.parse(await reply.json());
    },
    meta: {
      follows: [
        { factory, kind: `task:${task}` },
        { factory, kind: `turn:${task}` },
      ],
    },
    refetchInterval: AGAIN_MS,
    // Without it the words are those of the answer the page has.
    retry: false,
  });

const ENDED: ReadonlySet<string> = new Set([
  "completed",
  "failed",
  "cancelled",
]);

/** `now` is when the server answered with the task: the newer of the two answers is shown. */
export function useStanding(
  task: StandingTask & {
    readonly id: string;
    readonly factory: { readonly id: string };
  },
  now: string,
): NowWords {
  const { ask } = useServices();
  const { data } = useQuery({
    ...nowQuery(ask, task.factory.id, task.id),
    enabled: !ENDED.has(task.status),
  });
  const newer =
    data !== undefined && Date.parse(data.now) >= Date.parse(now)
      ? data
      : undefined;
  const clock = useClockTime(newer?.now ?? now);
  if (newer === undefined) return nowWords(task, clock);
  const { status, statusSince, doing } = newer;
  return nowWords({ ...task, status, statusSince, doing }, clock);
}
