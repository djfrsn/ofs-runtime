/** The workers of a stage of what happened, and the ways from it to the stage's own page. */
import {
  AttemptLine,
  StageWorkers,
  WorkedFor,
  WorkerLine,
} from "../../kit/stage-list.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { taskPlaceAddress } from "./place.ts";
import type { TaskData } from "./reads.ts";
import type { Entry } from "./rows.ts";

/** The address of the thread of a visit's worker; none for a stage no worker is at. */
export const threadOf = (task: TaskData, n: number | undefined) =>
  n === undefined || task.stageVisits[n - 1]?.worker === undefined
    ? undefined
    : taskPlaceAddress(task.factory.id, task.id, { stage: n });

/** How long a visit's work took: the way to the visit's own page. */
export function Worked(props: {
  readonly entry: Extract<Entry, { kind: "worked" }>;
  readonly task: TaskData;
}) {
  const { entry, task } = props;
  return (
    <WorkedFor
      text={entry.text}
      to={taskPlaceAddress(task.factory.id, task.id, { stage: entry.n })}
    />
  );
}

/**
 * The way to the conversation of a visit's worker: its thread, asked to have that open. A visit that
 * ended before its agent had a turn has none.
 */
export function talkOf(task: TaskData, n: number | undefined) {
  const to = threadOf(task, n);
  const visit = task.stageVisits[(n ?? 0) - 1];
  return to === undefined || (visit?.turns === 0 && visit.endedAt !== undefined)
    ? undefined
    : `${to}&conversation=open`;
}

/**
 * The workers of a visit, under its stage. The block of an opened stage names its worker itself
 * (`opened.tsx`), so only the attempts stay there, where there are any to show.
 */
export function Workers(props: {
  readonly entry: Extract<Entry, { kind: "workers" }>;
  readonly task: TaskData;
  readonly open: boolean;
}) {
  const { entry, task, open } = props;
  if (open && entry.attempts.length === 0) return null;
  // The attempts say more than the one line of the worker, where there are any to show.
  return (
    <StageWorkers label={`Workers of ${stageName(entry.visit.stage)}`}>
      {entry.attempts.length === 0
        ? entry.workers.map((worker) => (
            <WorkerLine
              key={worker.name}
              {...worker}
              to={threadOf(task, entry.n)}
            />
          ))
        : entry.attempts.map(({ output, ...attempt }) => (
            <AttemptLine
              key={attempt.attempt}
              {...attempt}
              output={output ? "Show output" : undefined}
            />
          ))}
    </StageWorkers>
  );
}
