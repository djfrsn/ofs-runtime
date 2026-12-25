/**
 * The form that marks a task resolved. A session that may give the command sends it from
 * here, after being asked once; one that may not has the same fields, the command they build, and
 * the server's reason. The notice of a failed task opens it; a cancelled task is resolved from a
 * terminal, as its board has no such button.
 */
import { useState } from "react";
import { Command } from "../../kit/command.tsx";
import { TextArea, TextField } from "../../kit/field.tsx";
import { GateActions, OffButton } from "../../kit/gate-card.tsx";
import { OverCard, QuietMark } from "../../kit/record.tsx";
import { Text } from "../../kit/text.tsx";
import { ActButton, type TaskActing } from "./act.tsx";
import { resolveCommand } from "./commands.ts";
import { taskDraft } from "./drafts.ts";
import type { TaskData } from "./reads.ts";

/** A full or abbreviated commit id, as `ofs resolve --commit` takes one. */
const COMMIT = /^[0-9a-fA-F]{4,40}$/;

export function ResolveForm(props: {
  readonly task: TaskData;
  readonly acting: TaskActing;
}) {
  const { task, acting } = props;
  const [commit, setCommit] = useState("");
  const [note, setNote] = useState("");
  const head = task.repositories.find(({ headCommit }) => headCommit);
  const may = acting.may("resolve");
  const sha = commit.trim();
  const badCommit = sha !== "" && !COMMIT.test(sha);
  const command = resolveCommand(task.id, note, commit);
  const missing =
    note.trim() === ""
      ? "Write a note first"
      : badCommit
        ? "Put the commit right first"
        : undefined;
  return (
    <OverCard
      title="Mark resolved"
      beside={
        may === true || may === undefined ? undefined : (
          <QuietMark icon="eye" text="Read only" />
        )
      }
    >
      <Text
        look="lead"
        text={`For a task whose work was finished another way. It stays ${task.status === "failed" ? "Failed" : "Cancelled"} and its end stays in the log; your note is added after it.`}
      />
      <TextField
        label="Commit (optional)"
        value={commit}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => setCommit(event.target.value)}
        error={
          badCommit
            ? "A commit id: 4 to 40 of the digits 0-9 and the letters a-f."
            : undefined
        }
        hint={
          head?.headCommit === undefined
            ? "Where the work landed, if it did."
            : `Where the work landed, if it did. The commit on the branch is ${head.headCommit.slice(0, 7)}.`
        }
      />
      <TextArea
        label="Note (required)"
        rows={2}
        keep={taskDraft(task, "resolve")}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        hint="What happened to the work, and why this task needs no more."
      />
      {may === undefined ? (
        // Until the server has said what the session may do, the button is off and says nothing.
        <GateActions>
          <OffButton look="primary" text="Mark resolved" why="" />
        </GateActions>
      ) : may === true ? (
        <GateActions>
          {missing === undefined ? (
            <ActButton
              acting={acting}
              act={{
                act: "resolve",
                note: note.trim(),
                ...(sha !== "" && { commit: sha }),
              }}
              look="primary"
              text="Mark resolved"
              title="Mark the task resolved"
              command={command}
              ask={{
                title: "Mark this task resolved?",
                description: `Your note is written to the task's log after its end, under ${acting.delegate === undefined ? "your name" : `the name of the delegate ${acting.delegate}`}. The task stays as it ended.`,
              }}
            />
          ) : (
            <OffButton look="primary" text="Mark resolved" why={missing} />
          )}
        </GateActions>
      ) : (
        <>
          <Command look="quiet" command={command} />
          <Text look="note" text={may} />
        </>
      )}
    </OverCard>
  );
}
