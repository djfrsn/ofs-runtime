/**
 * Under what happened to a task: the messages that are on their way to a worker, and the box a
 * person writes one in. It sends what `ofs say` sends. Whether the task takes a message and whom
 * it goes to is the server's answer, by the rule of that command; whether this session may send
 * one is asked as for every command of a person.
 */
import { type ReactNode, useState } from "react";
import { ActRefused } from "../../kit/gate-card.tsx";
import { ScrollWindow } from "../../kit/follow-window.tsx";
import { QuietLine } from "../../kit/record.tsx";
import { ReplyForm } from "../../kit/reply.tsx";
import { StageList } from "../../kit/stage-list.tsx";
import { Text } from "../../kit/text.tsx";
import { useTaskAct } from "./act.tsx";
import { sayCommand } from "./commands.ts";
import { taskDraft } from "./drafts.ts";
import type { Entry } from "./entry.ts";
import { deliveryWords, isOnItsWay, type MessagesData } from "./messages.ts";
import { isStarting } from "./path.ts";
import type { TaskData } from "./reads.ts";
import { Row } from "./row.tsx";
import { CommandButton, IN_TERMINAL, pillOf } from "./state.tsx";
import { StageName } from "../../kit/stage-name.tsx";

/** Where the task stands, for the line of the box. */
const Context = ({ task }: { readonly task: TaskData }) => (
  <>
    {task.stage !== undefined && (
      <>
        at <StageName plain id={task.stage} /> ·{" "}
      </>
    )}
    {pillOf(task).word.toLowerCase()}
  </>
);

interface ReplyProps {
  readonly task: TaskData;
  readonly messages: MessagesData;
  /** What happened to the task: the messages on their way are among it. */
  readonly entries: readonly Entry[];
  readonly now: string;
  /** What the task waits for a person to say: it stands in the place of the box. */
  readonly question: ReactNode;
}

function Box({ task, messages }: Pick<ReplyProps, "task" | "messages">) {
  const [text, setText] = useState("");
  const acting = useTaskAct(task, "here");
  const { reply } = messages;
  const last = task.stageVisits.findLast((visit) => visit.worker)?.worker;
  const to = "to" in reply ? reply.to : (last ?? "the worker");
  // Why the task takes no message comes first: the command would be refused with the same words.
  const closed = "refused" in reply ? reply.refused : undefined;
  const may = acting.may("say");
  const barred = may === true || closed !== undefined ? undefined : may;
  const { refused } = acting;
  const hint =
    barred === undefined
      ? deliveryWords(task, to)
      : "This control room may not send a message.";
  return (
    <ReplyForm
      to={to}
      context={<Context task={task} />}
      text={text}
      keep={taskDraft(task, "say", to)}
      onText={setText}
      onSend={() => acting.give({ act: "say", to, text }, () => setText(""))}
      sending={acting.sending === "say"}
      off={closed !== undefined || may !== true}
      hint={closed === undefined ? hint : undefined}
    >
      {refused !== undefined && (
        <ActRefused
          label="The message was not sent"
          title="The message was not sent"
          reason={refused.message}
          command={refused.command}
        />
      )}
      {/* A refusal that says the same is not said twice. */}
      {closed !== undefined && refused?.message !== closed && (
        <Text look="note" text={closed} />
      )}
      {barred !== undefined && (
        <CommandButton
          text="Send from a terminal"
          title="Send the message"
          about={`${barred.replace(/\.$/, "")}. ${IN_TERMINAL}`}
          command={sayCommand(task.id, to, text)}
        />
      )}
    </ReplyForm>
  );
}

export function Reply(props: ReplyProps) {
  const { task, entries, now } = props;
  const onTheirWay = entries.filter(isOnItsWay);
  if (task.status === "queued" || isStarting(task))
    return (
      <QuietLine text="You can message the task once its first stage starts." />
    );
  return (
    <>
      {onTheirWay.length > 0 && (
        <ScrollWindow low label="Messages on their way">
          <StageList label="Messages on their way">
            {onTheirWay.map((entry) => (
              <Row
                key={entry.id}
                entry={entry}
                task={task}
                now={now}
                newest={entry === entries.at(-1)}
              />
            ))}
          </StageList>
        </ScrollWindow>
      )}
      {/* What is written is for this task: the page of another one has a box of its own. */}
      {props.question ?? (
        <Box key={task.id} task={task} messages={props.messages} />
      )}
    </>
  );
}
