/**
 * How a task ended, over both columns, where no answer is waited for: that it was cancelled, that a
 * person finished it, or that there was nothing to change. A failure is a question (`failed.tsx`).
 */
import { Notice } from "../../kit/record.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { type TaskActing, TaskActRefused, useTaskAct } from "./act.tsx";
import { LooksFinishedOver } from "./looks-finished.tsx";
import type { TaskData } from "./reads.ts";
import { RetryButton } from "./retry.tsx";
import { Settled } from "./settled.tsx";
import { cancelledBy, shortCommit } from "./stepped-in.tsx";
import { StageName } from "../../kit/stage-name.tsx";

/** The board's button that runs the task again from where it stopped. */
export function Retry(props: {
  readonly task: TaskData;
  readonly acting: TaskActing;
  /** Without it, it is the main button of what it stands in. */
  readonly look?: "secondary";
}) {
  const { stage, id } = props.task;
  return (
    <RetryButton
      task={id}
      acting={props.acting}
      look={props.look ?? "primary"}
      icon={<RecordIcon name="play" />}
      text={
        stage === undefined ? (
          "Retry"
        ) : (
          // One part of the button, so that the space in it is kept.
          <span>
            Retry from <StageName plain id={stage} />
          </span>
        )
      }
      cancelled
    />
  );
}

interface OverProps {
  readonly task: TaskData;
  readonly now: string;
}

/** Over both columns: whether the task is finished after all, or else what its end was. */
export const Over = (props: OverProps) => (
  <LooksFinishedOver task={props.task}>
    <End {...props} />
  </LooksFinishedOver>
);

/** Of a completed task whose work was on its base before: why it has no pull request. */
function Unchanged({ task }: { readonly task: TaskData }) {
  const { status, nothingDelivered: held } = task;
  if (status !== "completed" || held === undefined) return null;
  return (
    <Notice
      tone="found"
      label="Nothing to change"
      title="Completed: nothing to change"
    >
      The work is on <code>{held.base}</code> as{" "}
      <code>{shortCommit(held.commit)}</code>.
    </Notice>
  );
}

/** What a person did to end the task, or what there was to do; a failure asks for an answer instead. */
function End({ task, now }: OverProps) {
  const acting = useTaskAct(task);
  const { status, stage } = task;
  if (task.finishedByHand !== undefined || task.resolved !== undefined)
    return <Settled task={task} now={now} />;
  if (status !== "cancelled") return <Unchanged task={task} />;
  const branch = task.repositories[0]?.branch;
  const by = cancelledBy(task);
  return (
    <>
      <Notice
        tone="quiet"
        label="Task cancelled"
        title={
          <>
            Cancelled
            {stage !== undefined && (
              <>
                {" "}
                during <StageName id={stage} />
              </>
            )}
            {by !== undefined && ` by ${by}`}
          </>
        }
        actions={<Retry task={task} acting={acting} />}
      >
        The work was stopped.
        {branch !== undefined && (
          <>
            {" "}
            Commits stay on <code>{branch}</code>.
          </>
        )}
      </Notice>
      <TaskActRefused acting={acting} />
    </>
  );
}
