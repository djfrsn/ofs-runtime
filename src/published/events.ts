/**
 * The published events: the small set of facts about tasks that a plugin, or another reader
 * outside the runtime, may see (docs/published-events.md, D-direction-3). The runtime's own log
 * (`src/exec/events.ts`) stays private and may change; these shapes are a promise.
 *
 * Within a version only an optional field may be added. A change of meaning is a new version with
 * a schema of its own, served beside the old one for one release.
 */
import { z } from "zod";

/** What every published event carries. */
const envelope = {
  id: z.string(),
  version: z.literal(1),
  time: z.iso.datetime(),
  factory: z.object({ id: z.string(), name: z.string() }),
  task: z.object({
    id: z.string(),
    ticket: z.string().optional(),
    name: z.string().optional(),
  }),
};

const taskCreated = z.object({
  ...envelope,
  type: z.literal("task.created"),
  started: z.object({
    via: z.enum(["cli", "mcp", "control-room", "poll", "runtime"]).optional(),
    automation: z.string().optional(),
  }),
});

const taskDelivered = z.object({
  ...envelope,
  type: z.literal("task.delivered"),
  delivery: z.object({ id: z.string(), revision: z.int().min(1) }),
  pullRequest: z.object({ url: z.string(), number: z.int() }),
  repository: z.string(),
  headCommit: z.string(),
  targetBranch: z.string(),
});

const taskEnded = z.object({
  ...envelope,
  type: z.literal("task.ended"),
  outcome: z.enum(["completed", "failed", "cancelled"]),
  resolved: z.boolean(),
});

const gateAnswered = z.object({
  ...envelope,
  type: z.literal("gate.answered"),
  gate: z.string(),
  stage: z.string(),
  choice: z.string().optional(),
  answeredBy: z.object({
    kind: z.enum(["person", "delegate", "agent", "runtime"]),
    name: z.string().optional(),
  }),
});

/** The schema of each published type and version. */
export const PUBLISHED_SCHEMAS = [
  taskCreated,
  taskDelivered,
  taskEnded,
  gateAnswered,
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
export type PublishedType = PublishedEvent["type"];

/** The published types, in the order of docs/published-events.md. */
export const PUBLISHED_TYPES: readonly PublishedType[] = [
  "task.created",
  "task.delivered",
  "task.ended",
  "gate.answered",
];

export type PublishedOf<T extends PublishedType> = Extract<
  PublishedEvent,
  { type: T }
>;
