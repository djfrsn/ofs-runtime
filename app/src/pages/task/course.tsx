/**
 * What a visit did beyond its one line, as rows of what happened: a delivery's row, a command's row
 * or what it waits for, and the line over a review.
 */
import { RoundLine } from "../../kit/review-round.tsx";
import { DeliveryBody } from "./course-delivery.tsx";
import type { CoursePart } from "./course-fold.ts";
import type { StageFold } from "../../kit/stage-list.tsx";
import { CommandBody } from "./course-wait.tsx";
import type { CourseData } from "./depth-reads.ts";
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

export function CourseBody(props: {
  readonly visit: CoursePart;
  readonly task: TaskData;
  readonly now: string;
  readonly fold?: StageFold | undefined;
}) {
  const { visit, task, now, fold } = props;
  if (visit.part === "round")
    return (
      <RoundLine
        text={`Review round ${visit.review?.round ?? 1}`}
        when={visit.when ?? ""}
      />
    );
  if (visit.delivery !== undefined)
    return (
      <DeliveryBody
        visit={visit}
        delivery={visit.delivery}
        task={task}
        now={now}
        fold={fold}
      />
    );
  if (visit.command !== undefined)
    return (
      <CommandBody
        visit={visit}
        command={visit.command}
        task={task}
        now={now}
        fold={fold}
      />
    );
  return null;
}
