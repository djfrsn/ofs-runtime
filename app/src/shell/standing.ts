/**
 * The state of a task in words, kept current while it is looked at: as the answer the page has says
 * it, and of an open task as the server says it now. A turn writes nothing to the log before it
 * ends, and no message tells of the machine's work pool, so what happens now is asked for again.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { z } from "zod";
import { nowWords } from "../data/doing.ts";
import { isPaused } from "../data/under-way.ts";
import { Doing, type StandingTask } from "../data/doing-facts.ts";
import { nowFacts } from "../data/now-facts.ts";
import type { Ask } from "../data/reads.ts";
import type { LineFact } from "../kit/line-facts.tsx";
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

type NamedTask = StandingTask & {
  readonly id: string;
  readonly factory: { readonly id: string };
};

/** What the server said since it answered with the task, at `now`; nothing while that is the newest. */
function useNewer(task: NamedTask, now: string) {
  const { ask } = useServices();
  const { data } = useQuery({
    ...nowQuery(ask, task.factory.id, task.id),
    enabled: !ENDED.has(task.status),
  });
  return data !== undefined && Date.parse(data.now) >= Date.parse(now)
    ? data
    : undefined;
}

/**
 * The task with whether its runner is there as the server says it now: no message tells of that.
 * The same object for as long as the answer the page has says it right.
 */
export function useWithRunner<
  Task extends NamedTask & {
    readonly turnInProgress?: { readonly runtimeAlive: boolean } | undefined;
  },
>(task: Task, now: string): Task {
  const newer = useNewer(task, now);
  const doing =
    newer?.status === task.status &&
    isPaused({ ...task, doing: newer.doing }) !== isPaused(task)
      ? newer.doing
      : task.doing;
  return useMemo(() => {
    const paused = isPaused({ ...task, doing });
    const { turnInProgress: turn } = task;
    const runs = turn !== undefined && turn.runtimeAlive && !paused;
    return doing === task.doing && runs === (turn?.runtimeAlive ?? false)
      ? task
      : {
          ...task,
          doing,
          ...(turn !== undefined && {
            turnInProgress: { ...turn, runtimeAlive: runs },
          }),
        };
  }, [task, doing]);
}

/** The task as the newer of the two answers has it, and the time it is now. */
function useCurrent(task: NamedTask, now: string) {
  const newer = useNewer(task, now);
  const clock = useClockTime(newer?.now ?? now);
  if (newer === undefined) return { current: task, clock };
  const { status, statusSince, doing } = newer;
  return { current: { ...task, status, statusSince, doing }, clock };
}

/** The state of the task in words: of the newer of the two answers. */
export function useStanding(task: NamedTask, now: string): NowWords {
  const { current, clock } = useCurrent(task, now);
  return nowWords(current, clock);
}

/** The moment a task is at: its words, and what a line that says only the state leaves out. */
interface Standing {
  readonly words: NowWords;
  readonly facts: readonly LineFact[];
}

/** The same, with what else is known of the moment, each fact under its label. */
export function useStandingFacts(task: NamedTask, now: string): Standing {
  const { current, clock } = useCurrent(task, now);
  return { words: nowWords(current, clock), facts: nowFacts(current, clock) };
}
