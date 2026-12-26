/**
 * What the page of a visit reads beside the visit in depth: the files it changed with their lines
 * (`GET /api/task/<id>/visit/<n>/files`), and the events of one kind that carry what no other read
 * says, as the outputs a stage was accepted with and what a gate showed.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import { useServices } from "../../shell/services.ts";
import {
  type ActivityData,
  activityQuery,
  type UnitData,
} from "./activity-reads.ts";
import {
  type EventKind,
  type ListedEventData,
  readOr,
  text,
  under,
} from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";

const Files = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("files"),
    count: z.number(),
    added: z.number(),
    removed: z.number(),
    files: z.array(
      z.object({
        repository: z.string(),
        path: z.string(),
        change: z.enum(["changed", "added", "removed", "renamed"]),
        added: z.number(),
        removed: z.number(),
        binary: z.boolean().optional(),
      }),
    ),
  }),
  z.object({ state: z.literal("gone"), why: text }),
]);
export type VisitFilesData = Extract<z.infer<typeof Files>, { state: "files" }>;

const filesQuery = (ask: Ask, factory: string, task: string, n: number) =>
  queryOptions({
    queryKey: ["task", task, "visit", n, "files"],
    queryFn: () => readOr(ask, under(task, `visit/${n}/files`), Files),
    // A visit has other files only once a commit is made, which is an event of the task.
    meta: { follows: [{ factory, kind: `task:${task}` }] },
    retry: false,
  });

/**
 * The files the visit changed: undefined while they are read, null where the server cannot say.
 */
export function useVisitFiles(
  task: TaskData,
  n: number,
  on: boolean,
): VisitFilesData | null | undefined {
  const { ask } = useServices();
  const read = useQuery({
    ...filesQuery(ask, task.factory.id, task.id, n),
    enabled: on,
  });
  if (read.isError) return null;
  return read.data?.state === "gone" ? null : read.data;
}

/** Every row of an answer that was given with its middle, in their order. */
const unitsOf = (answer: ActivityData): readonly UnitData[] => [
  ...answer.start,
  ...(answer.middle?.units ?? []),
  ...(answer.current === undefined ? [] : [{ turn: answer.current }]),
  ...answer.end,
];

/** What an activity holds of one kind in a visit, with nothing left out. */
export function useVisitUnits(
  task: TaskData,
  n: number,
  kind: EventKind,
  on: boolean,
) {
  const { ask } = useServices();
  const read = useQuery({
    ...activityQuery(
      ask,
      { factory: task.factory.id, task: task.id },
      { of: n, kinds: [kind] },
      true,
    ),
    enabled: on,
  });
  const answer = read.data?.activity;
  const units = useMemo(
    () => (answer == null ? [] : unitsOf(answer)),
    [answer],
  );
  return { units, failed: read.isError || answer === null, read: answer };
}

/** The events of one kind in a visit, oldest first; none while they are read. */
export const useVisitEvents = (
  ...asked: Parameters<typeof useVisitUnits>
): readonly ListedEventData[] =>
  useVisitUnits(...asked).units.flatMap((unit) =>
    "event" in unit ? [unit.event] : [],
  );
