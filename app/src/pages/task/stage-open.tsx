/** A stage of what happened, opened in place: the visit at a glance, and the way to it in depth. */
import {
  AttemptLine,
  StageWorkers,
  WorkedFor,
  WorkerLine,
} from "../../kit/stage-list.tsx";
import type { TaskData } from "./reads.ts";
import type { Entry } from "./rows.ts";

/** How long a visit's work took. */
export function Worked(props: {
  readonly entry: Extract<Entry, { kind: "worked" }>;
  readonly task: TaskData;
}) {
  return <WorkedFor text={props.entry.text} />;
}

/** The workers of a visit, under its stage. */
export function Workers(props: {
  readonly entry: Extract<Entry, { kind: "workers" }>;
  readonly task: TaskData;
}) {
  const { entry } = props;
  // The attempts say more than the one line of the worker, where there are any to show.
  return (
    <StageWorkers text={entry.text}>
      {entry.attempts.length === 0
        ? entry.workers.map((worker) => (
            <WorkerLine key={worker.name} {...worker} />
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
