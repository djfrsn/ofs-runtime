/**
 * The pull requests of a task as their forge has them (`src/ui/server/api/pull-requests-types.ts`),
 * read again for as long as the server says something of them can change. A page that is not seen
 * reads nothing; one that is seen again reads at once.
 */
import { focusManager, queryOptions, useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { useServices } from "../../shell/services.ts";
import { readOr, text, under } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";

const Check = z.object({
  name: z.string(),
  // A state of a newer server is no verdict this page knows, and never a pass.
  state: z
    .enum([
      "failed",
      "stopped",
      "running",
      "queued",
      "expected",
      "passed",
      "skipped",
    ])
    .catch("stopped"),
  required: z.boolean(),
  detail: text,
  by: text,
  startedAt: text,
  endedAt: text,
  url: text,
});

/** What the pull request changes against its target; an answer that says it otherwise says nothing. */
const Changes = z
  .object({
    files: z.number(),
    added: z.number(),
    removed: z.number(),
    list: z.array(
      z.object({
        path: z.string(),
        added: z.number(),
        removed: z.number(),
        change: z
          .enum(["changed", "added", "removed", "renamed"])
          .optional()
          .catch(undefined),
      }),
    ),
  })
  .optional()
  .catch(undefined);

const Reading = z.object({
  readAt: z.string(),
  title: z.string(),
  body: z.string(),
  state: z.enum(["draft", "open", "merged", "closed"]),
  commit: z.string(),
  standing: z.enum(["current", "behind", "other"]),
  pushed: text,
  checks: z.array(Check),
  unread: z.number(),
  changes: Changes,
});

const Pull = z.object({
  url: z.string(),
  number: z.number(),
  reading: Reading.optional(),
  failed: z.object({ reason: z.string(), at: z.string() }).optional(),
  landed: z.object({ commit: text }).optional(),
});

const Pulls = z.object({
  now: z.string(),
  pulls: z.array(Pull),
  againMs: z.number().optional(),
});

export type CheckData = z.infer<typeof Check>;
export type ReadingData = z.infer<typeof Reading>;
export type ChangesData = NonNullable<z.infer<typeof Changes>>;
type PullData = z.infer<typeof Pull>;

/** Until the control room's own server is asked again after it did not answer. */
const SERVER_MS = 10_000;

/** For so long an answer serves each part of the page that is drawn after it came. */
const JUST_READ_MS = 5_000;

const pullsQuery = (ask: Ask, factory: string, task: string, seen: boolean) =>
  queryOptions({
    queryKey: ["task", task, "pull-requests"],
    queryFn: () => readOr(ask, under(task, "pull-requests"), Pulls),
    enabled: seen,
    meta: { follows: [{ factory, kind: `task:${task}` }] },
    // The server says when it can have changed; nothing that is over is read again.
    staleTime: ({ state }) =>
      state.data === null || (state.data && state.data.againMs === undefined)
        ? Number.POSITIVE_INFINITY
        : 0,
    refetchOnMount: ({ state }) =>
      Date.now() - state.dataUpdatedAt > JUST_READ_MS,
    refetchInterval: ({ state }) =>
      state.status === "error" ? SERVER_MS : (state.data?.againMs ?? false),
  });

/** Whether the page is seen: its tab is in front. */
const useSeen = () =>
  useSyncExternalStore(
    (changed) => focusManager.subscribe(changed),
    () => focusManager.isFocused(),
  );

/** One pull request of the task, and what the page can say of the read itself. */
export interface LivePull {
  /**
   * Absent while nothing was answered, and where the server names no such pull request. Without a
   * reading and without a problem, it is what the task's log knows, and the forge is being asked.
   */
  readonly pull?: PullData | undefined;
  /** When it was answered: the server's time, and this machine's. */
  readonly answered?: { readonly now: number; readonly here: number };
  /** Why there is nothing newer: of the forge's read, or `server` and `older` of the server's own. */
  readonly problem?: string | undefined;
}

/** What the forge says of the pull request at `url`, for as long as somebody looks. */
export function useLivePull(task: TaskData, url: string): LivePull {
  const { ask } = useServices();
  const seen = useSeen();
  const { data, dataUpdatedAt, isError } = useQuery(
    pullsQuery(ask, task.factory.id, task.id, seen),
  );
  // A server from before there was such a read answers that it has none.
  if (data === null) return { problem: "older" };
  const pull = data?.pulls.find((one) => one.url === url);
  // An answer that does not name it is none about it.
  const missing = data !== undefined && pull === undefined;
  const problem = isError
    ? "server"
    : (pull?.failed?.reason ?? (missing ? "unexpected" : undefined));
  return {
    pull,
    problem,
    ...(data !== undefined && {
      answered: { now: Date.parse(data.now), here: dataUpdatedAt },
    }),
  };
}
