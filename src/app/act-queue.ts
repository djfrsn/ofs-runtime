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
 * What `ofs queue move`, `drop`, `restore`, `set --looked-at`, `undo`, `pause` and `resume`, `ofs queue lane add`,
 * `rename`, `order`, `delete` and `slots`, `ofs queue slots`, and `ofs queue draft rename`, `discard`, `commit` and `seen` do.
 */
export const QUEUE_ACTS = [
  "move",
  "drop",
  "restore",
  "looked-at",
  "undo",
  "pause",
  "resume",
  "add-lane",
  "rename-lane",
  "order-lanes",
  "delete-lane",
  "slots",
  "lane-slots",
  "rename-draft",
  "discard-draft",
  "commit",
  "seen",
] as const;

const line = z.string().trim().min(1).max(500);
const Step = z.enum(["top", "up", "down", "end", "backlog"]);
/**
 * Where tasks are moved to: a step where they stand, in front of another task, the end or with
 * `front` the front of a lane (without a name the only one, or the queue without lanes), or the
 * Backlog.
 */
export const QueueTarget = z.union([
  Step,
  z.strictObject({ before: line }),
  z.strictObject({ lane: line.optional(), front: z.boolean() }),
]);
export type QueueTarget = z.infer<typeof QueueTarget>;
/** One that is a word of its own, as the option of `ofs queue move` that says it. */
export const isStep = (to: QueueTarget): to is z.infer<typeof Step> =>
  Step.options.some((step) => step === to);
/** What is paused: a lane by its name, a task by its key, or without either the whole queue. */
const paused = z
  .union([z.strictObject({ lane: line }), z.strictObject({ task: line })])
  .optional();
/** How many there shall be, never "one more": sent twice, it is as after the first. */
const slots = z.number().int().min(0).max(1000);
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
    to: QueueTarget,
  }),
  z.strictObject({ ...every, act: z.literal("drop"), key: line }),
  z.strictObject({ ...every, act: z.literal("restore"), key: line }),
  /** Its details were read again and still hold. */
  z.strictObject({ ...every, act: z.literal("looked-at"), key: line }),
  /** The number of the change to take back. */
  z.strictObject({
    ...every,
    act: z.literal("undo"),
    change: z.number().int().min(1),
  }),
  z.strictObject({ ...every, act: z.literal("pause"), what: paused }),
  z.strictObject({ ...every, act: z.literal("resume"), what: paused }),
  /** A lane is named by its name. */
  z.strictObject({ ...every, act: z.literal("add-lane"), name: line }),
  z.strictObject({
    ...every,
    act: z.literal("rename-lane"),
    lane: line,
    name: line,
  }),
  /** Every lane once, in the order they are to stand in. */
  z.strictObject({
    ...every,
    act: z.literal("order-lanes"),
    lanes: z.array(line).min(1).max(1000),
  }),
  z.strictObject({ ...every, act: z.literal("delete-lane"), lane: line }),
  /** The factory's number, or how many of it are kept for other work. */
  z.strictObject({
    ...every,
    act: z.literal("slots"),
    what: z.enum(["total", "benchmarks", "automations", "repairs"]),
    slots,
  }),
  /** Every other lane gives or takes the difference, or the lane `with` alone. */
  z.strictObject({
    ...every,
    act: z.literal("lane-slots"),
    lane: line,
    slots,
    with: line.optional(),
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
