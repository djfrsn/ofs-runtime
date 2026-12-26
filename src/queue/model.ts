/**
 * What the queue of a factory holds (docs/queue.md): its tasks with their whole request, the lanes
 * and the Backlog they stand in, the drafts beside them, and the slots. A change is worked out on
 * a `Queue` in memory (`write.ts`) and kept as the fields it gave another value.
 */
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { QueueDiff, QueueField } from "../exec/queue-record.js";
import { LookupError } from "../runtime/records.js";

/** Why a change of the queue, or a question about it, is refused. */
export class QueueError extends LookupError {}

const documentSchema = z.object({
  name: z.string(),
  title: z.string(),
  kind: z.enum(["html", "markdown", "text"]),
  size: z.number(),
  /** The text is `blobs/<sha256>` of the factory's store. */
  sha256: z.string(),
});

export type QueueDocument = z.infer<typeof documentSchema>;

/** What a person or an agent writes of a task. */
const content = {
  title: z.string(),
  request: z.string(),
  criteria: z.array(z.string()),
  documents: z.array(documentSchema),
  /** The keys it waits for. */
  after: z.array(z.string()),
  /** Paths or globs it expects to change. */
  files: z.array(z.string()),
  /** The branch it starts from and lands on. */
  branch: z.string().nullable(),
  /** The machine that does it, when it is one by name. */
  on: z.string().nullable(),
  /** The label it is grouped by. */
  feature: z.string().nullable(),
  note: z.string().nullable(),
};

const contentSchema = z.object(content);
export type Content = z.infer<typeof contentSchema>;
const someContent = contentSchema.partial();
export type SomeContent = z.infer<typeof someContent>;
/** The fields of a task that a write may give. */
export const CONTENT = contentSchema.keyof().options;

/** What is written of a task against the code of that day. */
export const DETAILS = ["request", "criteria", "documents"] as const;

/** What the details of a task rest on, noted when they were last saved (`rests.ts`). */
const restsSchema = z.object({
  /** The commit of the branch it lands on; `null` when git did not say it. */
  commit: z.string().nullable(),
  /** The commit that named its ticket there, which whoever saved them went past. */
  ticket: z.string().nullable(),
  /** Clock ms of that saving, or of when they were last looked at. */
  at: z.number(),
  /** Clock ms of when they last got another text. */
  written: z.number(),
});

const taskSchema = z.object({
  title: content.title.default(""),
  request: content.request.default(""),
  criteria: content.criteria.default([]),
  documents: content.documents.default([]),
  after: content.after.default([]),
  files: content.files.default([]),
  branch: content.branch.default(null),
  on: content.on.default(null),
  feature: content.feature.default(null),
  note: content.note.default(null),
  state: z
    .enum([
      "draft",
      "queued",
      "started",
      "landed",
      "failed",
      "cancelled",
      "dropped",
    ])
    .default("draft"),
  /** The task of the factory that does it, or that failed or was cancelled. */
  taskId: z.string().nullable().default(null),
  /** The newest task of its key that had failed or was cancelled when it was queued: it says nothing of it. */
  past: z.string().nullable().default(null),
  paused: z.boolean().default(false),
  /** `null` for one without details, or saved before this was noted. */
  rests: restsSchema.nullable().default(null),
  /** A person does it, no agent. Only an import says so. */
  byPerson: z.boolean().default(false),
  /** Pull requests that are this work, from before tasks had keys. Only an import has them. */
  pulls: z.array(z.number()).default([]),
  /** The plan it came with: the name of the draft it was committed from, or of the imported plan. */
  plan: z.string().nullable().default(null),
  /** An agent wrote it since the draft was last marked as seen. */
  isNew: z.boolean().default(false),
  /**
   * What a field said before it was changed: in a draft before an agent changed it since the draft
   * was last marked as seen, in the queue since the task was queued.
   */
  was: someContent.default({}),
  /** Taken out of its draft; `unseen` when an agent did it since the draft was last marked as seen. */
  removed: z.enum(["seen", "unseen"]).nullable().default(null),
});

export type QueueTask = z.infer<typeof taskSchema>;

const laneSchema = z.object({
  /** `null` for the pool: the one lane of a queue without lanes. */
  name: z.string().nullable().default(null),
  /** For tasks. The pool has all of the factory's, and none are written for it. */
  slots: z.number().default(0),
  /**
   * The slots it had when somebody last divided them, while the factory's number is another than
   * then; `null`: `slots` says it. When the number is what it was, the lane has these again.
   */
  given: z.number().nullable().default(null),
  paused: z.boolean().default(false),
  tasks: z.array(z.string()).default([]),
});

export type Lane = z.infer<typeof laneSchema> & { id: string };

const draftSchema = z.object({
  name: z.string().default(""),
  /** What it is for, in a sentence. */
  about: z.string().nullable().default(null),
  tasks: z.array(z.string()).default([]),
  /** The keys its commit queued; `null` while it is open. */
  committed: z.array(z.string()).nullable().default(null),
});

export type Draft = z.infer<typeof draftSchema> & { id: string };

const planSchema = z.object({
  goal: z.string().default(""),
  /** The file it was imported from. */
  file: z.string().nullable().default(null),
  /** Why it was paused, `true` where the file did not say. */
  paused: z.union([z.string(), z.boolean()]).default(false),
  releases: z
    .array(
      z.object({
        needs: z.array(z.string()),
        when: z.string().nullable(),
        raises: z.string().nullable(),
        released: z.string().nullable(),
      }),
    )
    .default([]),
});

/** What is known of a plan besides its tasks, for the tab Plans. */
export type QueuePlan = z.infer<typeof planSchema> & { name: string };

export const RESERVED = ["benchmarks", "automations", "repairs"] as const;
export type Reserved = (typeof RESERVED)[number];

/** As `limits.parallelRuns` is when a machine sets none. */
const FIRST_SLOTS = 2;

/** The lane that tasks started outside the queue count in; a person may add it to give it slots. */
export const UNPLANNED = "Unplanned";

const queueSchema = z.object({
  paused: z.boolean().default(false),
  /** Why the runner paused it by itself (`stop.ts`); `null` when it did not. */
  stopped: z.string().nullable().default(null),
  /** Clock ms of the last time the paused queue was resumed: what failed before counts no more. */
  resumed: z.number().nullable().default(null),
  /** The number a person gave the factory; `null`: what the machine's config gives it. */
  total: z.number().nullable().default(null),
  benchmarks: z.number().default(0),
  automations: z.number().default(0),
  repairs: z.number().default(0),
  /** The ids of the lanes and of the drafts, and the names of the plans, in their order. */
  lanes: z.array(z.string()).default([]),
  drafts: z.array(z.string()).default([]),
  plans: z.array(z.string()).default([]),
  backlog: z.array(z.string()).default([]),
  /** What an import brought, so that none brings it again: `task:…`, `lane:…`, `plan:…`. */
  imported: z.array(z.string()).default([]),
});

export type Queue = Omit<
  z.infer<typeof queueSchema>,
  "lanes" | "drafts" | "plans" | "total"
> & {
  /** All slots of the factory; the reserved ones are among them. */
  total: number;
  /** The number is the factory's own; else it is the machine's (`facts.ts` puts it here). */
  own: boolean;
  /** Never empty: a queue without lanes has the pool. */
  lanes: Lane[];
  drafts: Draft[];
  plans: QueuePlan[];
  tasks: Map<string, QueueTask>;
};

/** Each with what is usual where nothing is given. */
export const newTask = (given: z.input<typeof taskSchema>): QueueTask =>
  taskSchema.parse(given);
export const newLane = (
  id: string,
  given: z.input<typeof laneSchema>,
): Lane => ({
  ...laneSchema.parse(given),
  id,
});
export const newDraft = (
  id: string,
  given: z.input<typeof draftSchema>,
): Draft => ({
  ...draftSchema.parse(given),
  id,
});
export const newPlan = (
  name: string,
  given: z.input<typeof planSchema>,
): QueuePlan => ({
  ...planSchema.parse(given),
  name,
});

/** The value of each field, by the thing it is of and its name. */
export type Fields = Map<string, Map<string, QueueDiff["new"]>>;

export function fieldsOf(rows: readonly QueueField[]): Fields {
  const fields: Fields = new Map();
  for (const { thing, field, value } of rows) {
    const of = fields.get(thing) ?? new Map<string, QueueDiff["new"]>();
    of.set(field, value);
    fields.set(thing, of);
  }
  return fields;
}

const POOL = "pool";

/** `first`: the number of slots of a factory that has none of its own. */
export function queueOf(fields: Fields, first = FIRST_SLOTS): Queue {
  const of = (thing: string) => Object.fromEntries(fields.get(thing) ?? []);
  const { lanes, drafts, plans, total, ...rest } = queueSchema.parse(
    of("queue"),
  );
  const reserved = reservedOf(rest);
  const all = total ?? Math.max(first, reserved + 1);
  const tasks = new Map<string, QueueTask>();
  for (const thing of fields.keys())
    if (thing.startsWith("task:"))
      tasks.set(thing.slice("task:".length), taskSchema.parse(of(thing)));
  return {
    ...rest,
    total: all,
    // What is kept for other work comes out of a number of the factory's own.
    own: total !== null || reserved > 0,
    // Until a lane was added or deleted only what differs from an empty pool is written.
    lanes: (lanes.length === 0 ? [POOL] : lanes).map((id) => {
      const lane = newLane(id, laneSchema.parse(of(`lane:${id}`)));
      return lane.name === null ? { ...lane, slots: all - reserved } : lane;
    }),
    drafts: drafts.map((id) =>
      newDraft(id, draftSchema.parse(of(`draft:${id}`))),
    ),
    plans: plans.map((name) =>
      newPlan(name, planSchema.parse(of(`plan:${name}`))),
    ),
    tasks,
  };
}

/** The fields of a thing that say something else than nothing. */
function said(
  schema: z.ZodType,
  value: QueueTask | Lane | Draft | QueuePlan | z.infer<typeof queueSchema>,
): Map<string, QueueDiff["new"]> {
  const usual = z.record(z.string(), z.json()).parse(schema.parse({}));
  const own = z.record(z.string(), z.json()).parse(schema.parse(value));
  return new Map(
    Object.entries(own).filter(
      ([field, now]) => !isDeepStrictEqual(now, usual[field]),
    ),
  );
}

export function flat(queue: Queue): Fields {
  const { lanes, drafts, plans, tasks, total, own, ...rest } = queue;
  const fields: Fields = new Map();
  fields.set(
    "queue",
    said(queueSchema, {
      ...rest,
      total: own ? total : null,
      lanes: lanes.map(({ id }) => id),
      drafts: drafts.map(({ id }) => id),
      plans: plans.map(({ name }) => name),
    }),
  );
  for (const lane of lanes)
    fields.set(
      `lane:${lane.id}`,
      said(
        laneSchema,
        lane.name === null ? { ...lane, slots: 0, given: null } : lane,
      ),
    );
  for (const draft of drafts)
    fields.set(`draft:${draft.id}`, said(draftSchema, draft));
  for (const plan of plans)
    fields.set(`plan:${plan.name}`, said(planSchema, plan));
  for (const [key, task] of tasks)
    fields.set(`task:${key}`, said(taskSchema, task));
  return fields;
}

/** What has another value in `after`, thing by thing. */
export function diffsOf(before: Fields, after: Fields): QueueDiff[] {
  const diffs: QueueDiff[] = [];
  for (const thing of new Set([...before.keys(), ...after.keys()])) {
    const old = before.get(thing);
    const now = after.get(thing);
    for (const field of new Set([
      ...(old?.keys() ?? []),
      ...(now?.keys() ?? []),
    ])) {
      const diff = {
        thing,
        field,
        old: old?.get(field) ?? null,
        new: now?.get(field) ?? null,
      };
      if (!isDeepStrictEqual(diff.old, diff.new)) diffs.push(diff);
    }
  }
  return diffs;
}

/** The slots that are kept for other work than tasks. */
const reservedOf = (queue: Pick<Queue, Reserved>): number =>
  RESERVED.reduce((sum, name) => sum + queue[name], 0);

export const taskSlots = (queue: Queue): number =>
  queue.total - reservedOf(queue);

/** Nothing has begun of it and it was not decided against: it can be moved and changed. */
export const isWaiting = ({ state, removed }: QueueTask): boolean =>
  (state === "queued" || state === "draft") && removed === null;

/** Without a request or without a criterion it cannot start. */
export const needsDetails = ({ request, criteria }: QueueTask): boolean =>
  request.trim() === "" || criteria.length === 0;

/** A list that tasks stand in, one after the other. */
export type Place =
  | { kind: "lane"; lane: Lane }
  | { kind: "backlog" }
  | { kind: "draft"; draft: Draft };

export const BACKLOG: Place = { kind: "backlog" };

export function tasksIn(queue: Queue, place: Place): string[] {
  if (place.kind === "backlog") return queue.backlog;
  return place.kind === "lane" ? place.lane.tasks : place.draft.tasks;
}

export function setTasks(queue: Queue, place: Place, keys: string[]): void {
  if (place.kind === "backlog") queue.backlog = keys;
  else if (place.kind === "lane") place.lane.tasks = keys;
  else place.draft.tasks = keys;
}

export const placesOf = (queue: Queue): Place[] => [
  ...queue.lanes.map((lane): Place => ({ kind: "lane", lane })),
  BACKLOG,
  ...queue.drafts.map((draft): Place => ({ kind: "draft", draft })),
];

/** Where a task stands; undefined for one that ended and stands nowhere. */
export const placeOf = (queue: Queue, key: string): Place | undefined =>
  placesOf(queue).find((place) => tasksIn(queue, place).includes(key));

export const samePlace = (a: Place | undefined, b: Place): boolean =>
  a !== undefined && nameOf(a) === nameOf(b);

/** A name of the place that no other has. */
export function nameOf(place: Place): string {
  if (place.kind === "backlog") return "queue";
  return place.kind === "lane"
    ? `lane:${place.lane.id}`
    : `draft:${place.draft.id}`;
}

/** The place in the words of a sentence. */
export function placeWords(place: Place): string {
  if (place.kind === "backlog") return "the Backlog";
  if (place.kind === "draft") return `the draft ${place.draft.name}`;
  return place.lane.name ?? "the queue";
}
