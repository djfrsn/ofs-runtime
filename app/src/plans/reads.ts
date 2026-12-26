/**
 * What the control room reads of a factory's plans (`GET /api/factory/<id>/plans`,
 * `src/ui/server/plans/`), and where they are shown. The folder stands in until the runtime plans by
 * itself: docs/ui.md, "The plan kept as files", says what goes with it.
 */
import { queryOptions, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { z } from "zod";
import type { Ask } from "../data/reads.ts";
import { pageAddress } from "../shell/address.ts";
import { useServices } from "../shell/services.ts";
import type { OpenStorage } from "../theme/mode.ts";

const Count = z.object({
  done: z.number(),
  running: z.number(),
  total: z.number(),
});

const Task = z.object({
  key: z.string(),
  title: z.string(),
  state: z.enum([
    "done",
    "running",
    "person",
    "paused",
    "away",
    "waiting",
    "not-started",
    "dropped",
  ]),
  waitsFor: z.array(z.string()).optional(),
  holdsUp: z.number().optional(),
  /** The machine of one that is away. */
  on: z.string().optional(),
  task: z.object({ id: z.string(), status: z.string() }).optional(),
  pulls: z
    .array(z.object({ number: z.number(), url: z.string().optional() }))
    .optional(),
});

const Group = z.object({
  group: z.string(),
  title: z.string().optional(),
  count: Count,
  tasks: z.array(Task),
});

const Plan = z.object({
  file: z.string(),
  goal: z.string(),
  /** With why, where the file says it. */
  paused: z
    .union([
      z.string().transform((why) => ({ why })),
      z.literal(true).transform(() => ({ why: undefined })),
    ])
    .optional(),
  count: Count,
  groups: z.array(Group),
  releases: z.array(
    z.object({
      needs: z.array(z.string()),
      raises: z.string().optional(),
      released: z.string().optional(),
      met: z.boolean(),
    }),
  ),
});

const Plans = z.object({
  /** Null where the repository has no branch of plans. */
  plans: z.array(Plan).nullable(),
  unread: z.array(z.object({ file: z.string(), reason: z.string() })),
  /** Neither of the two where no order of work is written. */
  queue: z
    .object({
      lanes: z.array(
        z.object({ lane: z.string(), tasks: z.array(z.string()) }),
      ),
      runnerStopped: z.boolean().optional(),
    })
    .optional(),
  queueUnread: z
    .object({
      file: z.string(),
      line: z.number().optional(),
      key: z.string().optional(),
      reason: z.string(),
    })
    .optional(),
});

export type PlansData = z.infer<typeof Plans>;
export type PlanData = z.infer<typeof Plan>;
export type GroupData = z.infer<typeof Group>;
export type TaskData = z.infer<typeof Task>;
export type CountData = z.infer<typeof Count>;

export const plansPath = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}/plans`;

/** A runner that stops writes no event: asked again by time. */
const RUNNER_MS = 30_000;

const plansQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["plans", factory],
    queryFn: async () => {
      const path = plansPath(factory);
      const reply = await ask(path);
      if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
      return Plans.parse(await reply.json());
    },
    // A task that starts, ends, or waits at a gate is told as `gates`; what lands as `plans`.
    meta: {
      follows: [
        { factory, kind: "plans" },
        { factory, kind: "gates" },
      ],
    },
    refetchInterval: ({ state }) => (state.data?.plans ? RUNNER_MS : false),
    retry: false,
  });

/** The list of plans is a tab of the Tasks page. */
export const plansAddress = (factory: string) =>
  `${pageAddress(factory, "tasks")}?tab=plans`;

const searchOf = (address: string) =>
  new URL(address, "http://control-room.invalid").searchParams;

export const asksForPlans = (address: string) =>
  searchOf(address).get("tab") === "plans";

/** The most tasks an address names; the first is where the list opens. */
const MOST_NEW = 100;

/** The queue, opened on tasks that were just committed to it. */
export const newInQueue = (factory: string, keys: readonly string[]) =>
  `${plansAddress(factory)}&${new URLSearchParams(keys.slice(0, MOST_NEW).map((key) => ["new", key]))}`;

/** The tasks an address says are new in the queue. */
export const newIn = (address: string): readonly string[] =>
  searchOf(address).getAll("new");

const keyOf = (factory: string) => `ofs-app-plans/${factory}`;

/** A browser that blocks storage throws where it is only named. */
function hadPlans(open: OpenStorage, factory: string): boolean {
  try {
    return open().getItem(keyOf(factory)) === "true";
  } catch {
    return false;
  }
}

function keepHas(open: OpenStorage, factory: string, has: boolean): void {
  try {
    open().setItem(keyOf(factory), String(has));
  } catch {
    // The tab then comes with the answer.
  }
}

/**
 * The plans of a factory. `has` says whether it keeps any: by the answer, and until it is here by
 * what this browser saw last, so the tab and the Dashboard's row have their place from the start.
 */
export function usePlans(factory: string) {
  const { ask, openStorage } = useServices();
  const { data, isError, dataUpdatedAt } = useQuery(plansQuery(ask, factory));
  const told = data === undefined ? undefined : data.plans !== null;
  useEffect(() => {
    if (told !== undefined) keepHas(openStorage, factory, told);
  }, [openStorage, factory, told]);
  return {
    data,
    isError,
    dataUpdatedAt,
    has: told ?? hadPlans(openStorage, factory),
  };
}
