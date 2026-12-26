/**
 * The facts beside a task that its course gives: where the work was merged from, which review it
 * is at, and when a command that waits is started again. A fact the course does not give has no
 * row; one the runtime does not store says so.
 */
import { useQuery } from "@tanstack/react-query";
import { FactName, FactNote, type FactRow } from "../../kit/record.tsx";
import { useClock } from "../../shell/clock.ts";
import { useServices } from "../../shell/services.ts";
import { type CourseData, courseQuery, NO_COURSE } from "./depth-reads.ts";
import { ChecksFact } from "./pull-live.tsx";
import type { TaskData } from "./reads.ts";
import { durationText } from "./words.ts";

const SECOND = 1000;
const MINUTE = 60 * SECOND;

/** A time left, to the minute: beside the task it changes once a minute, and nothing beside it moves. */
const nearly = (ms: number) =>
  ms < MINUTE ? "in under 1m" : `in ${durationText(ms - (ms % MINUTE))}`;

/** The target of the last delivery, and what became of a conflict with it. */
function deliveryFacts(task: TaskData, course: CourseData): FactRow[] {
  const deliveries = course.visits.flatMap(({ delivery }) =>
    delivery === undefined ? [] : [delivery],
  );
  const last = deliveries.at(-1);
  if (last === undefined) return [];
  const sync = last.syncs.at(-1);
  const base = sync?.base ?? last.base;
  const rows: FactRow[] = [];
  if (base !== undefined)
    rows.push({
      label: "Target branch",
      value: (
        <FactName text={base} of="the target branch">
          {sync?.target !== undefined && (
            <FactNote text={` @ ${sync.target.slice(0, 7)}`} />
          )}
        </FactName>
      ),
    });
  const met = (outcome: string) =>
    deliveries.some(({ syncs }) =>
      syncs.some((one) => one.outcome === outcome),
    );
  if (met("conflict"))
    rows.push({
      label: "Merge",
      value:
        sync?.outcome === "conflict"
          ? `Conflict in ${sync.conflictCount} ${sync.conflictCount === 1 ? "file" : "files"}`
          : "Conflict resolved",
    });
  if (last.pullRequest !== undefined)
    rows.push({
      label: "CI",
      value: <ChecksFact task={task} delivery={last.pullRequest} />,
    });
  return rows;
}

/** The rows of the facts card that the task's course gives. */
export function useCourseFacts(task: TaskData, now: string): FactRow[] {
  const { ask } = useServices();
  const { data: course = NO_COURSE, isPending } = useQuery(
    courseQuery(ask, task.factory.id, task.id),
  );
  const at = useClock(now);
  const rows = deliveryFacts(task, course);
  const reviews = course.visits.filter(({ review }) => review !== undefined);
  if (reviews.length > 1)
    rows.push({ label: "Review round", value: String(reviews.length) });
  const wait =
    task.status === "waiting_retry"
      ? course.visits.at(-1)?.command?.wait
      : undefined;
  // Without a command that is run again, the task waits for its agent's usage limit, and says so.
  const forLimit = task.status === "waiting_retry" && !isPending && !wait;
  if (forLimit && task.waiting !== undefined)
    rows.push({ label: "Waiting for", value: task.waiting });
  if (wait !== undefined) {
    rows.push({
      label: "Runs again",
      value: (
        <>
          {nearly(Date.parse(wait.dueAt) - at)}
          <FactNote
            text={` · every ${durationText(wait.intervalSeconds * SECOND)}`}
          />
        </>
      ),
    });
    if (wait.timeoutSeconds !== undefined) {
      const end =
        (Date.parse(wait.firstStartedAt) || Date.parse(wait.at)) +
        wait.timeoutSeconds * SECOND;
      rows.push({
        label: "Times out",
        value: nearly(end - at),
      });
    }
  }
  return rows;
}
