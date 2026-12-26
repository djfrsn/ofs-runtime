/**
 * What the page and its server say to each other about a released version a person has tried
 * (`POST /api/act/version`, the act of `ofs done`). One schema for both sides, as `act.ts` has for
 * the other acts; this module imports zod alone.
 */
import { z } from "zod";

/** Where the answer to a version is sent. */
export const VERSION_PATH = "/api/act/version";

const id = z.string().trim().min(1).max(500);

export const VersionBody = z.strictObject({
  /** The factory's id. */
  factory: id,
  version: id,
  /** The tasks that are done, as the page showed them: a task it did not show is not marked. */
  done: z.array(id).max(5000),
  /** The tasks something is wrong with, and what. */
  wrong: z
    .array(
      z.strictObject({
        task: id,
        note: z.string().trim().min(1).max(100_000),
      }),
    )
    .max(5000),
});
export type VersionBody = z.infer<typeof VersionBody>;

/** What the server says once all of it is recorded; the counts are 0 when it was before. */
export const VersionActed = z.object({
  done: z.number(),
  reopened: z.number(),
  /** Whether a runner is alive to take the reopened tasks on. */
  runnerAlive: z.boolean(),
});
export type VersionActed = z.infer<typeof VersionActed>;
