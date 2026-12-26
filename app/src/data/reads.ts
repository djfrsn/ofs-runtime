/**
 * What the frame reads of the server's API (`src/ui/server/api-types.ts` has its answers), and what
 * the reads of a page are built on (`pages/<page>/reads.ts`). The live stream is opened in
 * `main.tsx`, and a theme's colours are read in `theme/theme.ts`. Every request is a GET, so none
 * changes the runtime. A schema names only the fields that are used here.
 */
import { QueryClient, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { LiveKey } from "./stale.ts";
import { CALLED } from "./title.ts";

/** How the page asks its server. `fetch` in the browser. */
export type Ask = (path: string) => Promise<Response>;

const Factory = z.object({ id: z.string(), name: z.string() });

const Gate = z.object({
  id: z.string(),
  factory: Factory,
  taskId: z.string(),
  ...CALLED,
  taskTitle: z.string(),
});

const Overview = z.object({
  machine: z.object({
    slotsUsed: z.number(),
    limit: z.number(),
    runtimeAlive: z.boolean(),
    /** The steps a runner that hands over still runs; absent while none does. */
    handingOver: z.number().optional(),
  }),
  gates: z.array(Gate),
  /** Tasks no runner has taken yet; an older server does not say. */
  queued: z.number().optional(),
  factories: z.array(
    Factory.extend({
      openGates: z.number(),
      /**
       * Tasks by id, as the Tasks page lists them (`src/ui/server/api/overview-counts-types.ts`): those
       * a runner has, those that wait on a person, and those that wait to run a step again. An older
       * server does not say.
       */
      listed: z
        .object({
          running: z.array(z.string()),
          waiting: z.array(z.string()).optional(),
          retrying: z.array(z.string()),
        })
        .optional(),
    }),
  ),
  /** Factories whose state cannot be read. */
  problems: z.array(Factory.extend({ message: z.string() })),
});

export type OverviewData = z.infer<typeof Overview>;
export type OpenGate = z.infer<typeof Gate>;

const Proposals = z.object({ open: z.number() });

const TaskOwner = z.object({
  task: z.object({ factory: Factory }),
});

const Runs = z.object({
  runs: z.array(z.object({ factory: Factory, runId: z.string() })),
});

async function read<T>(
  ask: Ask,
  path: string,
  schema: z.ZodType<T>,
): Promise<T> {
  const found = await find(ask, path, schema);
  if (found === null) throw new Error(`${path} is not there`);
  return found;
}

/** Null when the server has no such thing, or says that nothing can have such a name (400). */
async function find<T>(
  ask: Ask,
  path: string,
  schema: z.ZodType<T>,
): Promise<T | null> {
  const reply = await ask(path);
  if (reply.status === 404 || reply.status === 400) return null;
  if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
  return schema.parse(await reply.json());
}

const everyFactory = (kind: LiveKey["kind"]): LiveKey => ({
  factory: "*",
  kind,
});

/** A runner that stops, and a proposal that is made or merged, write no event: asked again by time. */
const RUNNER_MS = 30_000;
/** While a runner hands over, the page counts its steps down. */
const HANDING_OVER_MS = 2000;
const PROPOSALS_MS = 60_000;

/** Not checked yet: whoever selects from it checks the fields it uses. */
const OverviewAnswer = z.looseObject({});
export type OverviewAnswer = z.infer<typeof OverviewAnswer>;

/**
 * The whole answer of the overview. The frame and a page each `select` the fields they use from it,
 * so it is asked for once for both, and both show the same moment.
 */
export const overviewAnswer = (ask: Ask) =>
  queryOptions({
    queryKey: ["overview"],
    queryFn: () => read(ask, "/api/overview", OverviewAnswer),
    meta: { follows: [everyFactory("tasks"), everyFactory("gates")] },
  });

const HandingOver = z.object({
  machine: z.object({ handingOver: z.number() }),
});

const selectOverview = (answer: OverviewAnswer) => Overview.parse(answer);

/** The factories, the runner and every open gate. */
export const overviewQuery = (ask: Ask) =>
  queryOptions({
    ...overviewAnswer(ask),
    select: selectOverview,
    refetchInterval: ({ state }) =>
      HandingOver.safeParse(state.data).success ? HANDING_OVER_MS : RUNNER_MS,
  });

/** How many proposals of a factory await an answer. */
export const proposalsQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["proposals", factory],
    queryFn: async () => {
      const path = `/api/frame/proposals?factory=${encodeURIComponent(factory)}`;
      return (await read(ask, path, Proposals)).open;
    },
    meta: { follows: [{ factory, kind: "proposals" }] },
    refetchInterval: PROPOSALS_MS,
  });

const Frame = z.object({
  /** The server's clock, which ages are counted from. */
  now: z.string(),
  version: z.string(),
  actor: z.object({ name: z.string() }),
  recent: z.array(
    z.object({
      factory: Factory,
      id: z.string(),
      ...CALLED,
      title: z.string(),
      status: z.string(),
      changedAt: z.string(),
      /** A person landed its work, whatever its status. */
      finishedByHand: z.object({}).optional().catch(undefined),
      /** It was running when its runner stopped. */
      paused: z.boolean().optional(),
      /** It is under way and waits: for a person to merge, or to run a step again. */
      waits: z.enum(["person", "step"]).optional().catch(undefined),
    }),
  ),
});

export type FrameData = z.infer<typeof Frame>;
export type RecentTask = FrameData["recent"][number];

/**
 * The runtime's version, who is at the page, and the tasks that changed last. Asked for once the
 * overview is there (`ready`), so nothing new is asked before the frame has drawn.
 */
export const frameQuery = (ask: Ask, ready: boolean) =>
  queryOptions({
    queryKey: ["frame"],
    enabled: ready,
    queryFn: () => read(ask, "/api/frame", Frame),
    meta: { follows: [everyFactory("tasks"), everyFactory("gates")] },
    // The ages it shows grow also while nothing happens.
    refetchInterval: PROPOSALS_MS,
  });

const FactoryStates = z.object({
  factories: z.array(
    z.object({
      id: z.string(),
      branch: z.string().optional(),
      errors: z.number(),
      canRun: z.boolean(),
    }),
  ),
});

export type FactoryState = z.infer<typeof FactoryStates>["factories"][number];

/** Until the states of the factories are asked for again without a reason. */
const STATES_MS = 5 * 60_000;

/**
 * Of every registered factory: its branch, and what the Blueprint finds wrong with it. The
 * server reads every factory's files for it (about 20 ms for six factories), and no event tells
 * that a file changed: it is asked for once the overview is there (`ready`), when the stream
 * connects or a factory becomes readable, and otherwise every five minutes.
 */
export const factoryStatesQuery = (ask: Ask, ready: boolean) =>
  queryOptions({
    queryKey: ["factory-states"],
    enabled: ready,
    queryFn: async () =>
      (await read(ask, "/api/frame/factories", FactoryStates)).factories,
    meta: { follows: [everyFactory("factories")] },
    refetchInterval: STATES_MS,
  });

/** What an old address names without its factory: a benchmark run, or one task or several. */
export interface Named {
  readonly kind: "tasks" | "run";
  readonly ids: readonly string[];
}

/** The id of the factory of the first of these tasks that exists; null when none does. */
async function ownerOfTasks(
  ask: Ask,
  [id, ...others]: readonly string[],
): Promise<string | null> {
  if (id === undefined) return null;
  const path = `/api/task/${encodeURIComponent(id)}`;
  const found = await find(ask, path, TaskOwner);
  return found?.task.factory.id ?? ownerOfTasks(ask, others);
}

async function ownerOfRun(
  ask: Ask,
  ids: readonly string[],
): Promise<string | null> {
  const { runs } = await read(ask, "/api/measure", Runs);
  return runs.find(({ runId }) => ids.includes(runId))?.factory.id ?? null;
}

/** The id of the factory of what is named; null when there is no such thing. */
export const ownerQuery = (ask: Ask, { kind, ids }: Named) =>
  queryOptions({
    queryKey: ["owner", kind, ids],
    queryFn: () =>
      kind === "run" ? ownerOfRun(ask, ids) : ownerOfTasks(ask, ids),
    // Asked again by time only until the server has answered.
    refetchInterval: ({ state }) =>
      state.status === "error" ? RUNNER_MS : false,
  });

/** The page's one query client. */
export const queryClient = () =>
  new QueryClient({
    defaultOptions: {
      queries: {
        // The live stream says what is stale, not the time.
        staleTime: Number.POSITIVE_INFINITY,
        // The server is on this machine: it answers also when the network is down.
        networkMode: "always",
        retry: 1,
      },
    },
  });
