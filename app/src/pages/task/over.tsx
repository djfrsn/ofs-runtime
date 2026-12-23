/** What stops a task that failed or was cancelled, over both columns, and the form that resolves it. */
import { useState } from "react";
import { Button, ButtonLink } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { TextArea, TextField } from "../../kit/field.tsx";
import { NotBuiltButton } from "../../kit/gate-card.tsx";
import { Notice, OverCard, QuietMark } from "../../kit/record.tsx";
import { RecordIcon } from "../../kit/record-icon.tsx";
import { Text } from "../../kit/text.tsx";
import { resolveCommand, retryCommand } from "./commands.ts";
import { attemptsAllowed, type BlueprintData, type TaskData } from "./reads.ts";
import { CommandButton, IN_TERMINAL, READ_ONLY } from "./state.tsx";
import { ago } from "./words.ts";

/** A reason as the log has it, as a sentence: with a capital, and a full stop where it has no end. */
function sentence(text: string): string {
  const words = text.trim();
  const start = words.slice(0, 1).toUpperCase() + words.slice(1);
  return /[.!?]$/.test(start) ? start : `${start}.`;
}

/**
 * The form that marks a task resolved: it builds the command, and sends nothing. The notice of a failed
 * task opens it; a cancelled task is resolved from a terminal, as its board has no such button.
 */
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

/** A task a person marked resolved: who, when, where the work is, and that its end stays as it was. */
function Resolved({
  task,
  now,
}: {
  readonly task: TaskData;
  readonly now: string;
}) {
  const { resolved, repositories, delivery, status } = task;
  if (resolved === undefined) return null;
  const repo = repositories[0]?.repository;
  const reason = task.failureReason;
  return (
    <Notice
      tone="done"
      label="Task resolved"
      title={`Resolved by ${resolved.actor?.name ?? resolved.by}`}
      when={ago(resolved.at, now)}
      foot={
        status === "failed"
          ? `This task failed${reason === undefined ? "" : `: ${reason}`}. That stays in its log and its numbers.`
          : "This task was cancelled. That stays in its log and its numbers."
      }
      actions={
        delivery === undefined ? (
          <NotBuiltButton
            icon={<RecordIcon name="outside" />}
            text="Open on GitHub"
            about="open the commit where the work is"
          />
        ) : (
          <ButtonLink
            text="Open on GitHub"
            to={{ kind: "outside", url: delivery.url }}
          />
        )
      }
    >
      {resolved.commit !== undefined && (
        <>
          The work is {repo === undefined ? "" : `in ${repo} `}as{" "}
          <code>{resolved.commit.slice(0, 7)}</code>.{" "}
        </>
      )}
      {sentence(resolved.note)}
    </Notice>
  );
}

/** That the commits of a task that stopped are still on its branch. */
const Kept = ({ branch }: { readonly branch: string | undefined }) =>
  branch === undefined ? null : (
    <>
      {" "}
      Commits stay on <code>{branch}</code>.
    </>
  );

/** What stops the task, or how a person ended it, over both columns. */
export function Over(props: {
  readonly task: TaskData;
  readonly blueprint: BlueprintData | null;
  readonly now: string;
}) {
  const { task, blueprint, now } = props;
  const [resolving, setResolving] = useState(false);
  const { status, stage, id } = task;
  if (status !== "failed" && status !== "cancelled") return null;
  if (task.resolved !== undefined) return <Resolved task={task} now={now} />;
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
      <CommandButton
        look="primary"
        icon={<RecordIcon name="play" />}
        text={stage === undefined ? "Retry" : `Retry from ${stage}`}
        title="Retry the task"
        about={IN_TERMINAL}
        command={retryCommand(id)}
      />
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
      {resolving && <ResolveForm task={task} />}
    </>
  );
}
