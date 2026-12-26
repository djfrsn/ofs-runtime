/**
 * What holds a task, as every page says it: `Held`, or that somebody paused it. A task whose running
 * step ends first is `Pausing`: its worker still works.
 */
import { z } from "zod";
import { doerOf } from "./who.ts";

/** Who paused or stopped a task and how (`TaskPauseView` of the server). */
export const Pause = z.object({
  how: z.enum(["pause", "stop"]),
  pausing: z.literal(true).optional(),
  by: z.string(),
  delegate: z.string().optional(),
  actor: z.object({ kind: z.string(), name: z.string() }).optional(),
  note: z.string().optional(),
});
export type PauseData = z.infer<typeof Pause>;

interface Held {
  readonly holds?:
    | readonly { readonly pause?: PauseData | undefined }[]
    | undefined;
}

export const pauseOf = ({ holds = [] }: Held): PauseData | undefined =>
  holds.find(({ pause }) => pause !== undefined)?.pause;

/** The word for the state of a task that something holds. */
export function heldWord(task: Held): "Held" | "Paused" | "Pausing" {
  const pause = pauseOf(task);
  if (pause === undefined) return "Held";
  return pause.pausing === true ? "Pausing" : "Paused";
}

/** Whether something holds the task and nothing works on it any more. */
export const standsStill = (task: Held): boolean =>
  (task.holds?.length ?? 0) > 0 && pauseOf(task)?.pausing !== true;

/** What holds it in a line: who paused it and why, else the server's words. */
export const holdText = (hold: {
  readonly message: string;
  readonly pause?: PauseData | undefined;
}): string =>
  hold.pause === undefined
    ? hold.message
    : `${pausedBy(hold.pause)}${hold.pause.note === undefined ? "" : `: ${hold.pause.note}`}`;

/** `Paused by sam`, `Stopped by foreman-bot`. */
export const pausedBy = (pause: PauseData): string =>
  `${pause.how === "stop" ? "Stopped" : "Paused"} by ${doerOf(pause).words}`;
