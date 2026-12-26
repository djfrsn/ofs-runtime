/**
 * What the activity of a visit reads (`VisitActivityResponse` and `TurnCallsResponse` in
 * `src/ui/server/api/visit-types.ts`): how the list begins and what is newest, the middle once it
 * is opened, and the calls of one turn once its line is. The server says when a call was added.
 */
import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { Ask } from "../../data/reads.ts";
import {
  Counts,
  type EventKind,
  followsWork,
  ListedEvent,
  readOr,
  text,
  under,
} from "./depth-reads.ts";

export const Call = z.object({
  turn: z.number(),
  n: z.number(),
  kind: z.string(),
  title: z.string(),
  command: text,
  decision: z.enum(["allowed", "denied"]).optional().catch(undefined),
  reason: text,
  from: z.enum(["runtime", "machine", "factory"]).optional().catch(undefined),
  output: text,
  status: text,
  at: text,
  endedAt: text,
  event: text,
});
export type CallData = z.infer<typeof Call>;

export const Turn = z.object({
  seq: z.number(),
  n: z.number(),
  events: z.array(z.string()),
  kind: z.string(),
  attempt: z.number(),
  stage: text,
  startedAt: z.string(),
  endedAt: text,
  running: z.boolean(),
  calls: z.number(),
});
export type TurnData = z.infer<typeof Turn>;

const Calls = z.object({
  turn: z.number(),
  n: z.number(),
  from: z.number(),
  to: z.number(),
  of: z.number(),
});
export type CallsData = z.infer<typeof Calls>;

const Unit = z.union([
  z.object({ event: ListedEvent }),
  z.object({ turn: Turn }),
  z.object({ call: Call }),
  z.object({ calls: Calls }),
]);
export type UnitData = z.infer<typeof Unit>;

const Activity = z.object({
  counts: Counts,
  total: z.number(),
  live: z.boolean(),
  start: z.array(Unit),
  middle: z
    .object({
      count: z.number(),
      calls: z.number(),
      turns: z.number(),
      commits: z.number(),
      failedChecks: z.number(),
      deniedCalls: z.number(),
      units: z.array(Unit).optional(),
    })
    .optional(),
  current: Turn.optional(),
  end: z.array(Unit),
});
export type ActivityData = z.infer<typeof Activity>;

/** Whose activity is listed: the visit with that number, or the whole task. */
export type ActivityOf = number | "all";

/** Without `kinds`, every kind but the runtime's own steps. Null where the server has no list. */
export const activityQuery = (
  ask: Ask,
  { factory, task }: { readonly factory: string; readonly task: string },
  list: { readonly of: ActivityOf; readonly kinds: readonly EventKind[] },
  middle: boolean,
) => {
  const kinds = list.kinds.join(",");
  const search = new URLSearchParams();
  if (kinds !== "") search.set("kind", kinds);
  if (middle) search.set("middle", "1");
  const asked = search.size === 0 ? "" : `?${search}`;
  return queryOptions({
    queryKey: ["task", task, "activity", list.of, kinds, middle],
    queryFn: async () => ({
      kinds,
      activity: await readOr(
        ask,
        under(task, `visit/${list.of}/activity${asked}`),
        Activity,
      ),
    }),
    meta: followsWork(factory, task),
    retry: false,
  });
};

const TurnCalls = z.object({ calls: z.array(Call), of: z.number() });

/** The calls of a turn from place `from` up to `to`. */
export const callsQuery = (
  ask: Ask,
  { factory, task }: { readonly factory: string; readonly task: string },
  of: ActivityOf,
  part: {
    readonly turn: number;
    readonly from: number;
    readonly to: number;
  },
) =>
  queryOptions({
    queryKey: ["task", task, "calls", of, part.turn, part.from, part.to],
    queryFn: () =>
      readOr(
        ask,
        under(
          task,
          `visit/${of}/calls/${part.turn}?from=${part.from}&to=${part.to}`,
        ),
        TurnCalls,
      ),
    meta: followsWork(factory, task),
    retry: false,
  });
