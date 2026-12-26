/**
 * The box of a task that has ended: words in it open the task again at the stage the server names,
 * and what runs again stands under it before they are sent. A task that cannot be opened again has
 * the box off with a short label, and a cancelled one also the way on, which is to retry it.
 */
import { type ComponentProps, type ReactNode, useState } from "react";
import { Button } from "../../kit/button.tsx";
import { ActRefused } from "../../kit/gate-card.tsx";
import type { LineFact } from "../../kit/line-facts.tsx";
import { Dialog, DialogClose } from "../../kit/overlay.tsx";
import type { ReplyForm } from "../../kit/reply.tsx";
import { SaysMore } from "../../kit/says-more.tsx";
import { stageName } from "../../kit/stage-words.ts";
import { Text } from "../../kit/text.tsx";
import type { TaskActing } from "./act.tsx";
import { reopenCommand } from "./commands.ts";
import { taskDraft } from "./drafts.ts";
import { type MessagesData, recipientOf } from "./messages.ts";
import { Retry } from "./over.tsx";
import type { TaskData } from "./reads.ts";
import { type ReopenData, useReopen } from "./reopen-reads.ts";
import { CommandButton, IN_TERMINAL } from "./state.tsx";

/** How many stages are named under the box: the rest are counted, and named in the card. */
const NAMED = 2;

const branchWords = ({ branch, unlessMerged }: ReopenData["kept"]) =>
  branch === undefined
    ? "A new one"
    : unlessMerged === true
      ? `${branch}, or a new one if it was merged`
      : branch;

/** "Runs again: Implement, Review and 2 more · 1 gate", and all of them by name in a card. */
function RunsAgain({ reopen }: { readonly reopen: ReopenData }) {
  const namesOf = (kind: "stage" | "gate") =>
    reopen.runsAgain
      .filter((step) => step.kind === kind)
      .map(({ name }) => stageName(name));
  const stages = namesOf("stage");
  const gates = namesOf("gate");
  const more = stages.length - NAMED;
  const facts: LineFact[] = [
    { label: "Stages", value: stages.join(", ") },
    ...(gates.length === 0
      ? []
      : [{ label: "Gates", value: gates.join(", ") }]),
    { label: "Branch", value: branchWords(reopen.kept) },
  ];
  return (
    <SaysMore facts={facts}>
      {`Runs again: ${stages.slice(0, NAMED).join(", ")}`}
      {more > 0 && ` and ${more} more`}
      {gates.length > 0 &&
        ` · ${gates.length} ${gates.length === 1 ? "gate" : "gates"}`}
    </SaysMore>
  );
}

/**
 * What the server said, without the ids of tasks: the page is of this one, and a command that is
 * named keeps a place for it.
 */
function reasonOf({ message }: { readonly message: string }, id: string) {
  const said = message
    .replaceAll(`task ${id}`, "the task")
    .replaceAll(id, "<task>")
    .replaceAll(/ \(t-[\da-z]+\)/g, "");
  return `${said.charAt(0).toUpperCase()}${said.slice(1)}`;
}

/** What the server said of a command it did not take, and the command to give in a terminal. */
function NotTaken(props: {
  readonly task: TaskData;
  readonly acting: TaskActing;
}) {
  const { task, acting } = props;
  const { refused, refusedAct } = acting;
  if (refused === undefined) return null;
  // It was sent to a worker, and the task ended before it came there: the box is another now.
  const late = refusedAct === "say" && refused.gone;
  const retried = refusedAct === "retry";
  const title = retried
    ? "The task was not retried"
    : "The message was not sent";
  return (
    <>
      <ActRefused
        label={title}
        title={title}
        reason={late ? "The task has ended." : reasonOf(refused, task.id)}
      />
      {!late && refused.command !== undefined && (
        <div className="ofs-reply-ended">
          <CommandButton
            text={
              retried ? "Retry from a terminal" : "Open again from a terminal"
            }
            title={retried ? "Retry the task" : "Open the task again"}
            about={IN_TERMINAL}
            command={refused.command}
          />
        </div>
      )}
    </>
  );
}

/** Asks once before words that were written to a worker at work open the task again. */
function AskFirst(props: {
  readonly reopen: ReopenData;
  readonly open: boolean;
  readonly onChange: (open: boolean) => void;
  readonly onYes: () => void;
}) {
  const { reopen, open, onChange, onYes } = props;
  return (
    <Dialog
      shown={{ open, onChange }}
      title="The task has ended. Open it again?"
      actions={
        <>
          <DialogClose>
            <Button>Not now</Button>
          </DialogClose>
          <DialogClose>
            <Button look="primary" onClick={onYes}>
              Open again
            </Button>
          </DialogClose>
        </>
      }
    >
      <RunsAgain reopen={reopen} />
    </Dialog>
  );
}

/** What the box says under its words, for each way the task stands. */
function under(props: {
  readonly task: TaskData;
  readonly acting: TaskActing;
  readonly reopen: ReopenData | null | undefined;
  readonly text: string;
}): ReactNode {
  const { task, acting, reopen, text } = props;
  if (task.status === "cancelled")
    return (
      <>
        <Text look="note" text="Cancelled" />
        <Retry task={task} acting={acting} look="secondary" />
      </>
    );
  // The line has its place while the server is asked.
  if (reopen === undefined) return <Text look="note" text="Ended" />;
  if (reopen === null)
    return <Text look="note" text="Cannot be opened again" />;
  const may = acting.may("reopen");
  return (
    <>
      <RunsAgain reopen={reopen} />
      {may !== undefined && may !== true && (
        <CommandButton
          text="Open again from a terminal"
          title="Open the task again"
          about={`${may.replace(/\.$/, "")}. ${IN_TERMINAL}`}
          command={reopenCommand(task.id, reopen.stage, text)}
        />
      )}
    </>
  );
}

/** What the box is given, whichever way the task stands. */
export type ReplyBox = Omit<
  ComponentProps<typeof ReplyForm>,
  "lookOf" | "text" | "onText" | "workers"
> & {
  readonly workers: MessagesData["workers"];
};

export function useEndedBox(props: {
  readonly task: TaskData;
  readonly messages: MessagesData;
  readonly acting: TaskActing;
  readonly chosen: string | undefined;
  readonly onChoose: (worker: string) => void;
  readonly text: string;
  /** The worker the words were begun for while the task went on. */
  readonly begunFor: string | undefined;
  readonly onSent: () => void;
}): ReplyBox {
  const { task, messages, acting, chosen, text } = props;
  const reopen = useReopen(task, chosen);
  const to = chosen ?? reopen?.worker ?? recipientOf(task, messages, chosen).to;
  const open = reopen !== undefined && reopen !== null;
  const [asking, setAsking] = useState(false);
  // Its draft keeps the name it had, which says after a reload too that they are not for this.
  const keep =
    props.begunFor === undefined
      ? taskDraft(task, "reopen")
      : taskDraft(task, "say", props.begunFor);
  const give = () => {
    if (open)
      acting.give(
        { act: "reopen", reason: text.trim(), from: reopen.stage },
        props.onSent,
        keep,
      );
  };
  return {
    to,
    // The round begins at the stage a worker had: one that had none has nowhere to begin.
    workers:
      task.status === "cancelled"
        ? []
        : messages.workers.filter(({ state }) => state !== "not-started"),
    onTo: props.onChoose,
    keep,
    onSend: props.begunFor === undefined ? give : () => setAsking(true),
    sending: acting.sending === "reopen" || acting.sending === "say",
    off: !open || acting.may("reopen") !== true,
    children: (
      <>
        <NotTaken task={task} acting={acting} />
        {open && (
          <AskFirst
            reopen={reopen}
            open={asking}
            onChange={setAsking}
            onYes={give}
          />
        )}
        <div className="ofs-reply-ended">
          {under({ task, acting, reopen, text })}
        </div>
      </>
    ),
  };
}
