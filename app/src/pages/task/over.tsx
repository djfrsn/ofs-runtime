/** What stops a task that failed or was cancelled, over both columns, and the form that resolves it. */
import { useState } from "react";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { TextArea, TextField } from "../../kit/field.tsx";
import { NotBuiltButton } from "../../kit/gate-card.tsx";
import { Notice, OverCard, QuietMark } from "../../kit/record.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { Text } from "../../kit/text.tsx";
import { resolveCommand, retryCommand } from "./commands.ts";
import type { TaskData } from "./reads.ts";
import { CommandButton, IN_TERMINAL, READ_ONLY } from "./state.tsx";

/** A reason as the log has it, as a sentence: with a capital, and a full stop where it has no end. */
function sentence(text: string): string {
  const words = text.trim();
  const start = words.slice(0, 1).toUpperCase() + words.slice(1);
  return /[.!?]$/.test(start) ? start : `${start}.`;
}

/** The form that marks a failed or cancelled task resolved: it builds the command, and sends nothing. */
function ResolveForm({ task }: { readonly task: TaskData }) {
  const [commit, setCommit] = useState("");
  const [note, setNote] = useState("");
  const head = task.repositories.find(({ headCommit }) => headCommit);
  return (
    <OverCard
      title="Mark resolved"
      beside={<QuietMark icon="eye" text="Read only" />}
    >
      <Text
        look="lead"
        text={`For a task whose work was finished another way. It stays ${task.status === "failed" ? "Failed" : "Cancelled"} and its end stays in the log; your note is added after it.`}
      />
      <TextField
        label="Commit (optional)"
        value={commit}
        onChange={(event) => setCommit(event.target.value)}
        hint={
          head?.headCommit === undefined
            ? "Where the work landed, if it did."
            : `Where the work landed, if it did. The commit on the branch is ${head.headCommit.slice(0, 7)}.`
        }
      />
      <TextArea
        label="Note (required)"
        rows={2}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        hint="What happened to the work, and why this task needs no more."
      />
      <Command look="quiet" command={resolveCommand(task.id, note, commit)} />
      <Text look="note" text={READ_ONLY} />
    </OverCard>
  );
}

/** What stops the task, or how a person ended it, over both columns. */
export function Over({ task }: { readonly task: TaskData }) {
  const [resolving, setResolving] = useState(false);
  const { status, stage, id } = task;
  if (status !== "failed" && status !== "cancelled") return null;
  const branch = task.repositories[0]?.branch;
  const at = stage === undefined ? null : <code>{stage}</code>;
  const kept =
    branch === undefined ? null : (
      <>
        {" "}
        Commits stay on <code>{branch}</code>.
      </>
    );
  const retry = (
    <CommandButton
      look="primary"
      icon={<RecordIcon name="play" />}
      text={stage === undefined ? "Retry" : `Retry from ${stage}`}
      title="Retry the task"
      about={IN_TERMINAL}
      command={retryCommand(id)}
    />
  );
  const resolve = task.resolved === undefined && (
    <Button
      aria-expanded={resolving}
      onClick={() => setResolving((open) => !open)}
    >
      <RecordIcon name="check" />
      Mark resolved
    </Button>
  );
  return (
    <>
      {status === "failed" ? (
        <Notice
          tone="fail"
          label="Task failed"
          title={at === null ? "Failed" : <>Failed at {at}</>}
          actions={
            <>
              {resolve}
              <NotBuiltButton
                icon={<RecordIcon name="back" />}
                text="Send back to…"
                about="send the task back to an earlier stage"
              />
              {retry}
            </>
          }
        >
          {sentence(task.failureReason ?? "The log gives no reason")}
          {kept}
        </Notice>
      ) : (
        <Notice
          tone="quiet"
          label="Task cancelled"
          title={at === null ? "Cancelled" : <>Cancelled during {at}</>}
          actions={
            <>
              {resolve}
              {retry}
            </>
          }
        >
          The work was stopped.{kept}
        </Notice>
      )}
      {resolving && task.resolved === undefined && <ResolveForm task={task} />}
    </>
  );
}
