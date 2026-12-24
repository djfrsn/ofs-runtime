/** What stops a task that failed or was cancelled, over both columns, and the form that resolves it. */
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { NotBuiltButton } from "../../kit/gate-card.tsx";
import { Notice } from "../../kit/record.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import {
  ActButton,
  type Asked,
  type TaskActing,
  TaskActRefused,
  useTaskAct,
} from "./act.tsx";
import { retryCommand } from "./commands.ts";
import { LooksFinishedOver } from "./looks-finished.tsx";
import { ResolveForm } from "./resolve-form.tsx";
import { attemptsAllowed, type BlueprintData, type TaskData } from "./reads.ts";
import { Settled } from "./settled.tsx";
import { shortCommit } from "./stepped-in.tsx";
import { sentence } from "./words.ts";

/** The stage the task was at before the one it stopped in: where it would be sent back to. */
const stageBefore = (task: TaskData) =>
  task.stageVisits.findLast(({ stage }) => stage !== task.stage)?.stage;

/** How often the stage it failed in was tried, of how often it may be: ` after 3 of 3 attempts`. */
function triedWords(task: TaskData, blueprint: BlueprintData | null): string {
  const last = task.stageVisits.at(-1);
  const tried = last?.stage === task.stage ? (last?.attempts?.length ?? 0) : 0;
  if (tried === 0) return "";
  const most = blueprint?.stages.find(({ name }) => name === task.stage);
  return most === undefined
    ? ` after ${tried} attempt${tried === 1 ? "" : "s"}`
    : ` after ${tried} of ${attemptsAllowed(most.maxAttempts)} attempts`;
}

/** That the commits of a task that stopped are still on its branch. */
const Kept = ({ branch }: { readonly branch: string | undefined }) =>
  branch === undefined ? null : (
    <>
      {" "}
      Commits stay on <code>{branch}</code>.
    </>
  );

/** What a delegate is asked before a retry. A person's goes at once. */
const RETRY_ASK: Asked = {
  title: "Retry this task?",
  description: "It goes on from the step that failed.",
  words: {
    label: "Note (optional)",
    hint: "Kept in the task's log with the retry.",
    missing: undefined,
    // The most the server reads (`src/app/act.ts`).
    most: 100_000,
    act: (note) => ({ act: "retry", note }),
  },
};

/** The board's button that runs the task again from where it stopped. */
function Retry(props: {
  readonly task: TaskData;
  readonly acting: TaskActing;
}) {
  const { stage, id, status } = props.task;
  const text = stage === undefined ? "Retry" : `Retry from ${stage}`;
  const icon = <RecordIcon name="play" />;
  // `ofs retry` takes a failed task only: for a cancelled one the button is drawn, and off.
  if (status !== "failed")
    return (
      <NotBuiltButton
        look="primary"
        icon={icon}
        text={text}
        about="retry a task that was cancelled"
      />
    );
  return (
    <ActButton
      acting={props.acting}
      act={{ act: "retry" }}
      look="primary"
      icon={icon}
      text={text}
      title="Retry the task"
      command={retryCommand(id)}
      ask={props.acting.delegate === undefined ? undefined : RETRY_ASK}
    />
  );
}

interface OverProps {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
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

/** What stops the task, or how a person ended it. */
function End(props: OverProps) {
  const { task, blueprint, now } = props;
  const [resolving, setResolving] = useState(false);
  const acting = useTaskAct(task);
  const { status, stage } = task;
  if (task.finishedByHand !== undefined || task.resolved !== undefined)
    return <Settled task={task} now={now} />;
  if (status !== "failed" && status !== "cancelled")
    return <Unchanged task={task} />;
  const at = stage === undefined ? null : <code>{stage}</code>;
  const before = stageBefore(task);
  const kept = <Kept branch={task.repositories[0]?.branch} />;
  // The design's order: what ends it, what sends it back, what settles it, and what tries again.
  const actions = (
    <>
      {status === "failed" && (
        <>
          <NotBuiltButton
            look="ghost"
            text="Cancel task"
            about="cancel a task that has failed"
          />
          <NotBuiltButton
            icon={<RecordIcon name="back" />}
            text={
              before === undefined ? "Send back to…" : `Send back to ${before}`
            }
            about="send the task back to an earlier stage"
          />
        </>
      )}
      {status === "failed" && (
        <Button
          aria-expanded={resolving}
          onClick={() => setResolving((open) => !open)}
        >
          <RecordIcon name="check" />
          Mark resolved
        </Button>
      )}
      <Retry task={task} acting={acting} />
    </>
  );
  return (
    <>
      {status === "failed" ? (
        <Notice
          tone="fail"
          label="Task failed"
          title={
            at === null ? (
              "Failed"
            ) : (
              <>
                Failed at {at}
                {triedWords(task, blueprint)}
              </>
            )
          }
          actions={actions}
        >
          {sentence(task.failureReason ?? "The log gives no reason")}
          {kept}
        </Notice>
      ) : (
        <Notice
          tone="quiet"
          label="Task cancelled"
          title={at === null ? "Cancelled" : <>Cancelled during {at}</>}
          actions={actions}
        >
          The work was stopped.{kept}
        </Notice>
      )}
      <TaskActRefused acting={acting} />
      {resolving && <ResolveForm task={task} acting={acting} />}
    </>
  );
}
