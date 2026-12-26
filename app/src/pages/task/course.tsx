/**
 * What a visit did beyond its one line, as rows of what happened: a delivery with its steps and its
 * pull request, a review with its findings, a command with its runs and what it waits for.
 */
import { RoundLine } from "../../kit/review-round.tsx";
import { DeliveryBody } from "./course-delivery.tsx";
import type { CoursePart } from "./course-fold.ts";
import { ReviewBody } from "./course-review.tsx";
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
  /** Its card is open at first. */
  readonly open: boolean;
  /** The visit was opened: what closes it. */
  readonly onClose?: (() => void) | undefined;
}) {
  const { visit, task, now, open, onClose } = props;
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
        onClose={onClose}
      />
    );
  if (visit.command !== undefined)
    return (
      <CommandBody
        visit={visit}
        command={visit.command}
        task={task}
        now={now}
        onClose={onClose}
      />
    );
  if (visit.review !== undefined)
    return (
      <ReviewBody visit={visit} review={visit.review} task={task} open={open} />
    );
  return null;
}
