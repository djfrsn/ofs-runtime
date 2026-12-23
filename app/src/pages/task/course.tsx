/**
 * What a visit did beyond its one line, as rows of what happened: a delivery with its steps and its
 * pull request, a review with its findings, a command with its runs and what it waits for.
 */
import type { CourseData, CourseVisitData } from "./depth-reads.ts";
import type { TaskData } from "./reads.ts";
import type { Source } from "./rows.ts";

/** One row for each visit that has something to say, at the time of its visit. */
export const courseRows =
  (course: CourseData): Source =>
  () =>
    course.visits
      .filter(
        ({ delivery, review, command }) =>
          delivery !== undefined ||
          review !== undefined ||
          command !== undefined,
      )
      .map((visit) => ({
        at: visit.startedAt,
        entries: [{ kind: "course", id: `course/${visit.n}`, visit } as const],
      }));

export function CourseBody(_props: {
  readonly visit: CourseVisitData;
  readonly task: TaskData;
  readonly now: string;
}) {
  return null;
}
