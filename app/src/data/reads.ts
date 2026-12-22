/**
 * What the frame reads of the server's API (`src/ui/server/api-types.ts` has its answers), and what
 * the reads of a page are built on (`pages/<page>/reads.ts`). The live stream is opened in
 * `main.tsx`, and a theme's colours are read in `theme/theme.ts`. Every request is a GET, so none
 * changes the runtime. A schema names only the fields that are used here.
 */
import { QueryClient, queryOptions } from "@tanstack/react-query";
import { z } from "zod";
import type { LiveKey } from "./stale.ts";

/** How the page asks its server. `fetch` in the browser. */
export type Ask = (path: string) => Promise<Response>;

const Factory = z.object({ id: z.string(), name: z.string() });

const Gate = z.object({
  id: z.string(),
  factory: Factory,
  taskId: z.string(),
  name: z.string().optional(),
  ticket: z.string().optional(),
  taskTitle: z.string(),
});

const Overview = z.object({
  machine: z.object({
    slotsUsed: z.number(),
    limit: z.number(),
    runtimeAlive: z.boolean(),
  }),
  gates: z.array(Gate),
  factories: z.array(Factory.extend({ openGates: z.number() })),
  /** Factories whose state cannot be read. */
  problems: z.array(Factory.extend({ message: z.string() })),
  /** Who is at this page. The API has no such field yet, so the page says that it is not known. */
  actor: z.object({ name: z.string() }).optional(),
});

export type OverviewData = z.infer<typeof Overview>;
export type OpenGate = z.infer<typeof Gate>;

const Improvement = z.object({
  proposals: z.array(z.object({ state: z.string() })),
});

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

const selectOverview = (answer: OverviewAnswer) => Overview.parse(answer);

/** The factories, the runner and every open gate. */
export const overviewQuery = (ask: Ask) =>
  queryOptions({
    ...overviewAnswer(ask),
    select: selectOverview,
    refetchInterval: RUNNER_MS,
  });

/** How many proposals of a factory await an answer. */
export const proposalsQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: ["proposals", factory],
    queryFn: async () => {
      const path = `/api/improve?factory=${encodeURIComponent(factory)}`;
      const { proposals } = await read(ask, path, Improvement);
      return proposals.filter(({ state }) => state === "open").length;
    },
    meta: { follows: [{ factory, kind: "proposals" }] },
    refetchInterval: PROPOSALS_MS,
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
