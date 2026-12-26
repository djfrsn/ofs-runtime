/** The workers of a stage of what happened, and the ways from it to the stage's own page. */
import { useState } from "react";
import { AttemptLine, type AttemptOutput } from "../../kit/attempt-line.tsx";
import { StageWorkers, WorkedFor } from "../../kit/stage-list.tsx";
import { WorkersFold } from "../../kit/stage-workers.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { useAttemptsSpent } from "./elapsed-stage.tsx";
import { talkOf, taskPlaceAddress, useTalks } from "./place.ts";
import type { AttemptRow } from "./entry.ts";
import type { TaskData } from "./reads.ts";
import type { Entry } from "./rows.ts";
import { useEventText } from "./visit-reads.ts";
import { VisitWorker } from "./worker-talk.tsx";

/** The address of the page of a visit; none for a stage no worker is at. */
export const pageOfVisit = (task: TaskData, n: number | undefined) =>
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

type WorkersEntry = Extract<Entry, { kind: "workers" }>;

/**
 * What the failed check of an attempt printed. Of a task that failed, that of the newest attempt is
 * open: it is why the task stopped. One that cannot be read has no place on the line.
 */
function useOutput(
  task: TaskData,
  event: string | undefined,
  opensByItself: boolean,
): AttemptOutput | undefined {
  // Until a person turns it: the task may fail while the page is open.
  const [turned, setTurned] = useState<boolean>();
  const open = turned ?? opensByItself;
  const { text, note, missing } = useEventText(
    task.id,
    event ?? "",
    "payload.output",
    event !== undefined && open,
  );
  if (event === undefined || missing) return undefined;
  return {
    open,
    onTurn: () => setTurned(!open),
    text: text === "" ? undefined : text,
    note: text === "" ? "It printed nothing." : note,
  };
}

/** One attempt; the only one of its visit leaves its time to the line over the stage. */
function Attempt(props: {
  readonly row: AttemptRow;
  readonly task: TaskData;
  readonly times: ReturnType<ReturnType<typeof useAttemptsSpent>>;
  readonly only: boolean;
  readonly open: boolean;
}) {
  const { row, task, times, only } = props;
  const { output: event, took, ...attempt } = row;
  const output = useOutput(task, event, props.open);
  return (
    <AttemptLine
      {...attempt}
      {...(!only && { took, ...times })}
      output={output}
    />
  );
}

/** A line for each attempt of a visit, with where its time went. */
function Attempts(props: {
  readonly entry: WorkersEntry;
  readonly task: TaskData;
}) {
  const { entry, task } = props;
  const spentOn = useAttemptsSpent(task, entry.n);
  const { attempts } = entry;
  const ends = task.status === "failed" && entry.n === task.stageVisits.length;
  return attempts.map((row) => (
    <Attempt
      key={row.attempt}
      row={row}
      task={task}
      times={spentOn(row.attempt)}
      only={attempts.length === 1}
      open={ends && row === attempts.at(-1)}
    />
  ));
}

/**
 * The workers of a visit, right under its stage: for each a line that opens its conversation.
 * Several are folded into one line, which is open while a conversation under it is; folding it closes
 * them, so that the address names no conversation that is out of sight.
 * Once the stage is opened its attempts follow, where there is more to say of them than how it ended.
 */
export function Workers(props: {
  readonly entry: WorkersEntry;
  readonly task: TaskData;
  readonly open: boolean;
  readonly now: string;
}) {
  const { entry, task, open, now } = props;
  const { n, visit, workers } = entry;
  const { talks, turn } = useTalks();
  const own = workers.map(({ place }) => talkOf(n, place));
  const lines = workers.map((worker) => (
    <VisitWorker
      key={worker.place ?? worker.name}
      {...worker}
      task={task}
      n={n}
      visit={visit}
      now={now}
    />
  ));
  return (
    <StageWorkers label={`Workers of ${stageName(visit.stage)}`}>
      {workers.length > 1 ? (
        <WorkersFold
          count={workers.length}
          opens={own.some((talk) => talks.includes(talk))}
          onClose={() => turn(own, false)}
        >
          {lines}
        </WorkersFold>
      ) : (
        lines
      )}
      {open && entry.attempts.length > 0 && (
        <Attempts entry={entry} task={task} />
      )}
    </StageWorkers>
  );
}
