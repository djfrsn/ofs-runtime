/**
 * What the control room reads of a factory's queue (`GET /api/factory/<id>/queue`, `QueueView` of
 * the runtime): the drafts, and every task with its request, criteria and documents. What a commit
 * or a move would do is asked of the server too, and never worked out here.
 */
import {
  keepPreviousData,
  queryOptions,
  useQuery,
} from "@tanstack/react-query";
import { z } from "zod";
import { isStep, QueueTarget } from "../../../src/app/act-queue.ts";
import type { Ask } from "../data/reads.ts";
import { pageAddress } from "../shell/address.ts";
import { useServices } from "../shell/services.ts";

const Document = z.object({
  name: z.string(),
  title: z.string(),
  kind: z.enum(["html", "markdown", "text"]),
  size: z.number(),
  sha256: z.string(),
});

const Content = z.object({
  title: z.string(),
  request: z.string(),
  criteria: z.array(z.string()),
  documents: z.array(Document),
  after: z.array(z.string()),
  files: z.array(z.string()),
  branch: z.string().nullable(),
  on: z.string().nullable(),
  feature: z.string().nullable(),
  note: z.string().nullable(),
});

const Task = Content.extend({
  key: z.string(),
  state: z.enum([
    "draft",
    "queued",
    "started",
    "landed",
    "failed",
    "cancelled",
    "dropped",
  ]),
  taskId: z.string().nullable(),
  paused: z.boolean(),
  /** A person does it: no agent is started for it. */
  byPerson: z.boolean().optional(),
  canStart: z.boolean().optional(),
  place: z
    .object({
      lane: z.string().optional(),
      pool: z.literal(true).optional(),
      backlog: z.literal(true).optional(),
      draft: z.string().optional(),
    })
    .optional(),
  waitsFor: z.array(
    z.object({
      key: z.string(),
      title: z.string().optional(),
      landed: z.boolean(),
      dropped: z.boolean().optional(),
    }),
  ),
  needsDetails: z.boolean(),
  /** Its own ticket is on its branch already, which keeps it from starting. */
  ticketLanded: z.boolean().optional(),
  /** What its details rest on has changed since they were saved: each change in a line. */
  checkAgain: z.array(z.string()).optional(),
  news: z.enum(["new", "changed", "removed"]).optional(),
  removed: z.boolean().optional(),
  /** What each changed field said before. */
  was: Content.partial().optional(),
  /** An agent is writing it. */
  editing: z.boolean().optional(),
  editedAt: z.string().optional(),
});

const Draft = z.object({
  id: z.string(),
  name: z.string(),
  about: z.string().nullable(),
  /** In their order. */
  tasks: z.array(z.string()),
  news: z.object({ new: z.number(), changed: z.number(), removed: z.number() }),
  /** An agent is editing it. */
  editing: z.boolean(),
  editedAt: z.string().optional(),
});

/** Which of a lane's tasks comes next; without a key it was started outside the queue. */
const Next = z
  .object({ key: z.string().nullable(), task: z.string().nullable() })
  .nullable()
  .optional();

/** What of the slots a lane has: how many, and the tasks that are in some. An older server does not say. */
const InSlots = {
  slots: z.number().optional(),
  running: z.array(z.string()).optional(),
};

const OtherWork = z.object({
  benchmarks: z.number(),
  automations: z.number(),
  repairs: z.number(),
});

/** How many tasks and other work run at once, and what is kept for other work. */
const Slots = OtherWork.extend({
  total: z.number(),
  /** The factory's number is its own: else others share it. */
  own: z.boolean(),
  running: OtherWork,
});

export const Queue = z.object({
  now: z.string(),
  factory: z.object({ id: z.string(), name: z.string() }),
  /** What an act names as the state it rests on. */
  version: z.number(),
  paused: z.boolean().optional(),
  /** Why it paused by itself, until it is resumed; it names each task that failed and its run. */
  stopped: z.string().optional(),
  /** Whose the next free slot is: a lane's (`null` without lanes), or other work's. */
  nextFree: z
    .union([
      z.object({ lane: z.string().nullable() }),
      z.object({ other: z.string() }),
    ])
    .nullable()
    .optional(),
  lanes: z.array(
    z.object({
      name: z.string(),
      paused: z.boolean(),
      tasks: z.array(z.string()),
      next: Next,
      ...InSlots,
    }),
  ),
  pool: z
    .object({ tasks: z.array(z.string()), next: Next, ...InSlots })
    .optional(),
  /** What was started outside the queue, while no lane has that name. */
  unplanned: z.object({ name: z.string(), ...InSlots }).optional(),
  slots: Slots.optional(),
  backlog: z.array(z.string()),
  drafts: z.array(Draft),
  tasks: z.array(Task),
});

const Preview = z.object({
  version: z.number(),
  moved: z.array(z.string()),
  /** The waiting tasks of the lane, as they would stand. */
  order: z.array(z.string()),
});

const Steps = z.object({
  steps: z.array(
    z.object({
      to: QueueTarget,
      /** What would come along. */
      moved: z.array(z.string()),
    }),
  ),
});

const Along = z.object({ moved: z.array(z.string()) });

const Deleted = z.object({
  /** What would go to the Backlog, from every lane. */
  moved: z.array(z.string()),
  /** The lane that shows what has begun in it; `null` when it is the last. */
  beside: z.string().nullable(),
});

export type QueueData = z.infer<typeof Queue>;
export type DraftData = z.infer<typeof Draft>;
export type QueuedTask = z.infer<typeof Task>;
export type DocumentData = z.infer<typeof Document>;
export type PreviewData = z.infer<typeof Preview>;
export type StepData = z.infer<typeof Steps>["steps"][number];

export const queuePath = (factory: string) =>
  `/api/factory/${encodeURIComponent(factory)}/queue`;

/** The address of a document of a task; its contents are in it, so that it is read again once they change. */
export const queuedDocumentPath = (
  factory: string,
  key: string,
  { name, sha256 }: DocumentData,
) =>
  `${queuePath(factory)}/task/${encodeURIComponent(key)}/document/${encodeURIComponent(name)}?of=${sha256.slice(0, 12)}`;

export interface CommitWhere {
  readonly draft: string;
  /** None for a queue that is one pool. */
  readonly lane: string | undefined;
  readonly front: boolean;
}

export const previewPath = (
  factory: string,
  { draft, lane, front }: CommitWhere,
) => {
  const asked = new URLSearchParams({ draft });
  if (lane !== undefined) asked.set("lane", lane);
  if (front) asked.set("front", "1");
  return `${queuePath(factory)}/commit?${asked}`;
};

export const stepsPath = (factory: string, keys: readonly string[]) =>
  `${queuePath(factory)}/steps?${new URLSearchParams(keys.map((key) => ["key", key]))}`;

const alongPath = (
  factory: string,
  { keys, to }: { readonly keys: readonly string[]; readonly to: QueueTarget },
) => {
  const asked = new URLSearchParams(keys.map((key) => ["key", key]));
  if (isStep(to)) {
    if (to === "backlog") asked.set("backlog", "1");
  } else if ("before" in to) asked.set("before", to.before);
  else {
    if (to.lane !== undefined) asked.set("lane", to.lane);
    if (to.front) asked.set("front", "1");
  }
  return `${queuePath(factory)}/move?${asked}`;
};

export const deletedPath = (factory: string, lane: string) =>
  `${queuePath(factory)}/delete-lane?${new URLSearchParams({ lane })}`;

async function read<Data>(
  ask: Ask,
  path: string,
  schema: z.ZodType<Data>,
): Promise<Data> {
  const reply = await ask(path);
  if (!reply.ok) throw new Error(`${path} answered ${reply.status}`);
  return schema.parse(await reply.json());
}

/** Every change of the queue is told as `plans`, and a task that starts or ends as `gates`. */
const follows = (factory: string) => ({
  follows: [
    { factory, kind: "plans" as const },
    { factory, kind: "gates" as const },
  ],
});

export const queueKey = (factory: string) => ["queue", factory] as const;

/** The mark of an agent's writing ends by the clock, and no change of the queue tells of that. */
const EDITING_MS = 15_000;

export const queueQuery = (ask: Ask, factory: string) =>
  queryOptions({
    queryKey: queueKey(factory),
    queryFn: () => read(ask, queuePath(factory), Queue),
    meta: follows(factory),
    refetchInterval: ({ state }) =>
      state.data?.drafts.some(({ editing }) => editing) ? EDITING_MS : false,
    retry: false,
  });

export function useQueue(factory: string) {
  const { ask } = useServices();
  const { data, isError, dataUpdatedAt, isPending, errorUpdateCount } =
    useQuery(queueQuery(ask, factory));
  // One that failed is asked again by each part that reads it, and is no news by then.
  return {
    data,
    isError,
    dataUpdatedAt,
    isAwaited: isPending && errorUpdateCount === 0,
  };
}

/** Where the tasks of a draft would sit; the last answer stands until the next one is here. */
export function usePreview(
  factory: string,
  where: CommitWhere,
  asks: { readonly on: boolean },
) {
  const { ask } = useServices();
  const path = previewPath(factory, where);
  return useQuery({
    queryKey: [...queueKey(factory), path],
    queryFn: () => read(ask, path, Preview),
    enabled: asks.on,
    meta: follows(factory),
    placeholderData: keepPreviousData,
    staleTime: 0,
    retry: false,
  });
}

const NONE: readonly string[] = [];

/** What would come along with a drop there; nothing while nothing is asked or known. */
export function useAlong(
  factory: string,
  aim:
    | { readonly keys: readonly string[]; readonly to: QueueTarget }
    | undefined,
): readonly string[] {
  const { ask } = useServices();
  const path = aim === undefined ? "" : alongPath(factory, aim);
  const { data } = useQuery({
    queryKey: [...queueKey(factory), path],
    queryFn: () => read(ask, path, Along),
    enabled: aim !== undefined,
    retry: false,
  });
  return data?.moved ?? NONE;
}

/** What goes where when the lane is deleted; not asked again of one that is being deleted. */
export function useDeleted(factory: string, lane: string, ended: boolean) {
  const { ask } = useServices();
  const path = deletedPath(factory, lane);
  return useQuery({
    queryKey: [...queueKey(factory), path],
    queryFn: () => read(ask, path, Deleted),
    enabled: !ended,
    meta: follows(factory),
    staleTime: 0,
    retry: false,
  });
}

/** Where these tasks can be moved to, each with what would come along. */
export const readSteps = async (
  ask: Ask,
  factory: string,
  keys: readonly string[],
): Promise<readonly StepData[]> =>
  (await read(ask, stepsPath(factory, keys), Steps)).steps;

/** The drafts are a tab of the Tasks page, and each has an address in it. */
export const draftsAddress = (factory: string, draft?: string) =>
  `${pageAddress(factory, "tasks")}?tab=drafts${draft === undefined ? "" : `&draft=${encodeURIComponent(draft)}`}`;

const searchOf = (address: string) =>
  new URL(address, "http://control-room.invalid").searchParams;

export const asksForDrafts = (address: string) =>
  searchOf(address).get("tab") === "drafts";

/** The draft an address names. */
export const draftIn = (address: string) =>
  searchOf(address).get("draft") ?? undefined;
