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
import {
  doingWords,
  isOnItsWay,
  type MessagesData,
  recipientOf,
  whenOf,
} from "./messages.ts";
import { isStarting } from "./path.ts";
import type { TaskData } from "./reads.ts";
import { Row } from "./row.tsx";
import { CommandButton, IN_TERMINAL } from "./state.tsx";
import { useWorkerLooks } from "./worker-looks.ts";

interface ReplyProps {
  readonly task: TaskData;
  readonly messages: MessagesData;
  /** What happened to the task: the messages on their way are among it. */
  readonly entries: readonly Entry[];
  readonly now: string;
  /** What the task waits for a person to say: it stands in the place of the box. */
  readonly question: ReactNode;
}

/** What a person chose for the messages of a task: it outlives the box, which a question takes away. */
interface Choice {
  /** The worker they go to; without one, the worker `ofs say` would write to. */
  readonly worker?: string;
  /** Whether they wait for the turn's end. */
  readonly held: boolean;
}

interface BoxProps extends Pick<ReplyProps, "task" | "messages" | "now"> {
  readonly choice: Choice;
  readonly onChoice: (choice: Choice) => void;
}

/**
 * The worker the draft is named after: the one the box writes to. Until the server has answered it
 * is the one the message was sent to: the task may go on to another meanwhile, and what is sent is
 * not for that one.
 */
function useDraftWorker(to: string, sending: boolean) {
  const [sentTo, setSentTo] = useState(to);
  return { worker: sending ? sentTo : to, onSend: () => setSentTo(to) };
}

function Box({ task, messages, now, choice, onChoice }: BoxProps) {
  const [text, setText] = useState("");
  const { held } = choice;
  const acting = useTaskAct(task, "here");
  // Why the task takes no message comes first: the command would be refused with the same words.
  const { to, closed } = recipientOf(task, messages, choice.worker);
  // A task that takes none has nobody to choose, and nothing to say of when.
  const workers = closed === undefined ? messages.workers : [];
  const worker = workers.find(({ name }) => name === to);
  const when = worker && whenOf(worker, held, task.runtimeAlive);
  const may = acting.may("say");
  const barred = may === true || closed !== undefined ? undefined : may;
  const { refused } = acting;
  const lookOf = useWorkerLooks(task.factory.id);
  const sending = acting.sending === "say";
  const draft = useDraftWorker(to, sending);
  const send = () => {
    draft.onSend();
    const act = { act: "say", to, text } as const;
    // The log says what the switch said, and nothing where there was nothing to choose.
    const way = when?.into === true ? "into-turn" : "after-turn";
    acting.give(when?.choice === true ? { ...act, way } : act, () =>
      setText(""),
    );
  };
  return (
    <ReplyForm
      to={to}
      workers={workers.map((one) => ({
        ...one,
        working: one.state === "working",
        doing: doingWords(one, now),
      }))}
      lookOf={lookOf}
      onTo={(name) => onChoice({ ...choice, worker: name })}
      when={
        when && {
          ...when,
          onChange: when.choice
            ? (into) => onChoice({ ...choice, held: !into })
            : undefined,
        }
      }
      text={text}
      keep={taskDraft(task, "say", draft.worker)}
      onText={setText}
      onSend={send}
      sending={sending}
      off={closed !== undefined || may !== true}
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
          command={sayCommand(task.id, to, text, when?.choice === true && held)}
        />
      )}
    </ReplyForm>
  );
}

/** What is written and chosen is for this task: the page of another one starts anew. */
export const Reply = (props: ReplyProps) => (
  <TaskReply key={props.task.id} {...props} />
);

function TaskReply(props: ReplyProps) {
  const { task, entries, now } = props;
  const [choice, setChoice] = useState<Choice>({ held: false });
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
      {props.question ?? (
        <Box
          task={task}
          messages={props.messages}
          now={now}
          choice={choice}
          onChoice={setChoice}
        />
      )}
    </>
  );
}
