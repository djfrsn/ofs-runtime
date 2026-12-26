/** The workers of a stage of what happened, and the ways from it to the stage's own page. */
import { AttemptLine } from "../../kit/attempt-line.tsx";
import { StageWorkers, WorkedFor } from "../../kit/stage-list.tsx";
import { WorkerRow, WorkersFold } from "../../kit/stage-workers.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { useAttemptsSpent } from "./elapsed-stage.tsx";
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

type WorkersEntry = Extract<Entry, { kind: "workers" }>;

/** A line for each attempt of a visit, with where its time went. */
function Attempts(props: {
  readonly entry: WorkersEntry;
  readonly task: TaskData;
}) {
  const { entry, task } = props;
  const spentOn = useAttemptsSpent(task, entry.n);
  return entry.attempts.map(({ output, ...attempt }) => (
    <AttemptLine
      key={attempt.attempt}
      {...attempt}
      {...spentOn(attempt.attempt)}
      output={output ? "Show output" : undefined}
    />
  ));
}

/**
 * The workers of a visit, right under its stage: a row for each, folded where there are several.
 * Once the stage is opened its attempts follow, where there is more to say of them than how it ended.
 */
export function Workers(props: {
  readonly entry: WorkersEntry;
  readonly task: TaskData;
  readonly open: boolean;
}) {
  const { entry, task, open } = props;
  const to = taskPlaceAddress(task.factory.id, task.id, { stage: entry.n });
  const rows = entry.workers.map((worker) => (
    <WorkerRow key={worker.name} {...worker} to={to} />
  ));
  return (
    <StageWorkers label={`Workers of ${stageName(entry.visit.stage)}`}>
      {rows.length > 1 ? (
        <WorkersFold count={rows.length}>{rows}</WorkersFold>
      ) : (
        rows
      )}
      {open && entry.attempts.length > 0 && (
        <Attempts entry={entry} task={task} />
      )}
    </StageWorkers>
  );
}
