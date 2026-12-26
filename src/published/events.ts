/**
 * The published events: the small set of facts about tasks that a plugin, or another reader
 * outside the runtime, may see (docs/published-events.md, 654). The runtime's own log
 * (`src/exec/events.ts`) stays private and may change; these shapes are a promise.
 *
 * Within a version only an optional field may be added. A change of meaning is a new version with
 * a schema of its own, served beside the old one for one release.
 */
import { z } from "zod";

/**
 * How far a published type is promised. `stable`: its version is 1 or more, and it changes only as
 * "Compatibility" in docs/published-events.md says. `experimental`: its version is 0, and it may
 * change or go in any release; a reader has to name it to get it.
 */
export type Stability = "stable" | "experimental";

/**
 * The published set: every type with the version of its shape and its stability. To promote an
 * experimental type, change its line here to `{ version: 1, stability: "stable" }` and its row in
 * docs/published-events.md.
 */
export const PUBLISHED = {
  "task.created": { version: 1, stability: "stable" },
  "task.delivered": { version: 1, stability: "stable" },
  "task.ended": { version: 1, stability: "stable" },
  "gate.answered": { version: 1, stability: "stable" },
  "gate.opened": { version: 0, stability: "experimental" },
  "task.paused": { version: 0, stability: "experimental" },
  "task.resumed": { version: 0, stability: "experimental" },
} as const satisfies Record<string, { version: number; stability: Stability }>;

export type PublishedType = keyof typeof PUBLISHED;

/** The version of a type's shape, as its own type: `1` for `task.ended`. */
export const versionOf = <T extends PublishedType>(
  type: T,
): (typeof PUBLISHED)[T]["version"] => PUBLISHED[type].version;

/** What every published event carries. */
const envelope = <T extends PublishedType>(type: T) => ({
  id: z.string(),
  type: z.literal(type),
  version: z.literal<(typeof PUBLISHED)[T]["version"]>(PUBLISHED[type].version),
  time: z.iso.datetime(),
  factory: z.object({ id: z.string(), name: z.string() }),
  task: z.object({
    id: z.string(),
    ticket: z.string().optional(),
    name: z.string().optional(),
  }),
});

const taskCreated = z.object({
  ...envelope("task.created"),
  started: z.object({
    via: z.enum(["cli", "mcp", "control-room", "poll", "runtime"]).optional(),
    automation: z.string().optional(),
  }),
});

const taskDelivered = z.object({
  ...envelope("task.delivered"),
  delivery: z.object({ id: z.string(), revision: z.int().min(1) }),
  pullRequest: z.object({ url: z.string(), number: z.int() }),
  repository: z.string(),
  headCommit: z.string(),
  targetBranch: z.string(),
});

const taskEnded = z.object({
  ...envelope("task.ended"),
  outcome: z.enum(["completed", "failed", "cancelled"]),
  resolved: z.boolean(),
});

const gateAnswered = z.object({
  ...envelope("gate.answered"),
  gate: z.string(),
  stage: z.string(),
  choice: z.string().optional(),
  answeredBy: z.object({
    kind: z.enum(["person", "delegate", "agent", "runtime"]),
    name: z.string().optional(),
  }),
});

/** Experimental: a gate of the task opened and waits for an answer. */
const gateOpened = z.object({
  ...envelope("gate.opened"),
  gate: z.string(),
  stage: z.string(),
});

/** Experimental: a person or a delegate paused the task, or stopped it. */
const taskPaused = z.object({
  ...envelope("task.paused"),
  how: z.enum(["pause", "stop"]),
});

/** Experimental: a paused or stopped task was resumed. */
const taskResumed = z.object({ ...envelope("task.resumed") });

/** The schema of each published type and version. */
export const PUBLISHED_SCHEMAS = [
  taskCreated,
  taskDelivered,
  taskEnded,
  gateAnswered,
  gateOpened,
  taskPaused,
  taskResumed,
] as const;

/**
 * Any published event. A field the schema does not know is dropped and not refused, so a reader
 * with an older copy of a version still reads an event with a newer optional field.
 */
export const publishedEventSchema = z.discriminatedUnion(
  "type",
  PUBLISHED_SCHEMAS,
);

export type PublishedEvent = z.output<typeof publishedEventSchema>;

/** The published types, in the order of docs/published-events.md. */
export const PUBLISHED_TYPES: readonly PublishedType[] = [
  "task.created",
  "task.delivered",
  "task.ended",
  "gate.answered",
  "gate.opened",
  "task.paused",
  "task.resumed",
];

/** What a reader gets who names no type: an experimental type is for those who ask for it. */
export const STABLE_TYPES: readonly PublishedType[] = PUBLISHED_TYPES.filter(
  (type) => PUBLISHED[type].stability === "stable",
);

export type PublishedOf<T extends PublishedType> = Extract<
  PublishedEvent,
  { type: T }
>;
