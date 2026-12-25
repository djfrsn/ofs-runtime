/** What the page calls a task: one rule for every place that lists or names one. */
import { z } from "zod";
import type { Titled } from "../kit/title.tsx";

/** What the server says a task is called by, in every answer that names one. */
export const CALLED = {
  ticket: z.string().optional(),
  name: z.string().optional(),
  /** The name was made from the request; a server of an older version does not say it. */
  standIn: z.boolean().optional(),
};

/** The longest title that can be written on the page (`src/exec/task-name.ts`). */
export const TITLE_MAX = 70;

interface Called {
  readonly id: string;
  readonly name?: string | undefined;
  readonly ticket?: string | undefined;
  readonly standIn?: boolean | undefined;
  /** The first line of the request, where the task is on record. */
  readonly title?: string | undefined;
}

/**
 * The task's title, else what stands in for one: the name made from the request, or the request's
 * first line. Its id is what is left for a task that nothing else is known of.
 */
export function titledOf(task: Called): Titled {
  const { id, name = "", ticket, title = "", standIn = false } = task;
  const given = name.trim() !== "";
  const text = given ? name : title.trim() || id;
  return {
    text,
    // A task named after its ticket says it once.
    ...(ticket !== undefined && ticket !== text && { ticket }),
    // An id is no start of a request, so it is not said to be one.
    ...((given ? standIn : text !== id) && { standIn: true }),
  };
}

/** What is said beside a title in plain words: that it is none yet, and its ticket. */
export const besideTitle = ({ ticket, standIn = false }: Titled) =>
  [standIn ? "no title yet" : undefined, ticket]
    .filter((words) => words !== undefined)
    .join(" · ");

/** The title with that beside it, for one line of plain words. */
export const titleLine = (task: Titled) =>
  [task.text, besideTitle(task)].filter((words) => words !== "").join(" · ");
