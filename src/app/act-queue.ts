/**
 * What the page and its server say to each other about changing the queue of a factory
 * (`POST /api/act/queue/<act>`, the acts of `ofs queue`). One schema for both sides, as `act.ts`
 * has for the other acts; this module imports zod alone. No act writes a task or its text: that is
 * the command line's alone (docs/ui.md, "Acting from the page").
 */
import { z } from "zod";

/** Where a change of the queue is sent: this, a slash and one of `QUEUE_ACTS`. */
export const QUEUE_ACT_PATH = "/api/act/queue";
/**
 * What `ofs queue move`, `drop`, `restore` and `undo`, and `ofs queue draft rename`, `discard`,
 * `commit` and `seen` do.
 */
export const QUEUE_ACTS = [
  "move",
  "drop",
  "restore",
  "undo",
  "rename-draft",
  "discard-draft",
  "commit",
  "seen",
] as const;

const line = z.string().trim().min(1).max(500);
/** Of every act: the factory by its id, and the version of the queue the page read. */
const every = {
  factory: line,
  from: z.number().int().min(0),
};

export const QueueAct = z.discriminatedUnion("act", [
  z.strictObject({
    ...every,
    act: z.literal("move"),
    /** They move together, and keep their order. */
    keys: z.array(line).min(1).max(1000),
    /** A step where they stand, or in front of another task there. */
    to: z.union([
      z.enum(["top", "up", "down", "end"]),
      z.strictObject({ before: line }),
    ]),
  }),
  z.strictObject({ ...every, act: z.literal("drop"), key: line }),
  z.strictObject({ ...every, act: z.literal("restore"), key: line }),
  /** The number of the change to take back. */
  z.strictObject({
    ...every,
    act: z.literal("undo"),
    change: z.number().int().min(1),
  }),
  /** A draft is named by its id. */
  z.strictObject({
    ...every,
    act: z.literal("rename-draft"),
    draft: line,
    name: z.string().max(500),
  }),
  z.strictObject({ ...every, act: z.literal("discard-draft"), draft: line }),
  z.strictObject({
    ...every,
    act: z.literal("commit"),
    draft: line,
    /** Its name; none for the only lane, or the queue without lanes. */
    lane: line.optional(),
    front: z.boolean().optional(),
  }),
  z.strictObject({ ...every, act: z.literal("seen"), draft: line }),
]);
export type QueueAct = z.infer<typeof QueueAct>;

/** What the server says of a change it made, as `ofs queue … --json` does. */
export const QueueActed = z.object({
  /** The version of the queue now. */
  version: z.number(),
  /** The number of the change, which `undo` takes; null when it was so already. */
  change: z.number().nullable(),
  summary: z.string(),
  /** What moved without being named. */
  moved: z.array(z.string()),
  notes: z.array(z.string()),
  /** The waiting tasks where they stand now, in their order. */
  order: z.array(z.string()).optional(),
});
export type QueueActed = z.infer<typeof QueueActed>;
