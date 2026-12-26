/**
 * Under what happened to a task: the messages that are on their way to a worker, and the box a
 * person writes one in. It sends what `ofs say` sends, and of a task that has ended what `ofs
 * reopen` does (`ended-reply.tsx`). Whether the task takes a message and whom it goes to is the
 * server's answer, by the rule of the command; whether this session may send one is asked as for
 * every command of a person.
 */
import { type ReactNode, useState } from "react";
import { ActRefused } from "../../kit/gate-card.tsx";
import { hasDraft } from "../../kit/draft.ts";
import { ScrollWindow } from "../../kit/follow-window.tsx";
import { QuietLine } from "../../kit/record.tsx";
import { ReplyForm } from "../../kit/reply.tsx";
import { StageList } from "../../kit/stage-list.tsx";
import { Text } from "../../kit/text.tsx";
import { hasEnded, type TaskActing, useTaskAct } from "./act.tsx";
import { sayCommand } from "./commands.ts";
import { taskDraft } from "./drafts.ts";
import { type ReplyBox, useEndedBox } from "./ended-reply.tsx";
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

/** The words in the box, and the way they are sent. */
interface Written {
  readonly acting: TaskActing;
  readonly text: string;
  readonly onSent: () => void;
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

/** The box while the task goes on: the words go to the worker, as `ofs say` sends them. */
function useSayBox(props: Omit<BoxProps, "now"> & Written): ReplyBox {
  const { task, messages, choice, onChoice, acting, text } = props;
  const { held } = choice;
  // Why the task takes no message comes first: the command would be refused with the same words.
  const { to, closed } = recipientOf(task, messages, choice.worker);
  // A task that takes none has nobody to choose, and nothing to say of when.
  const workers = closed === undefined ? messages.workers : [];
  const worker = workers.find(({ name }) => name === to);
  const when = worker && whenOf(worker, held, task.runtimeAlive);
  const may = acting.may("say");
  const barred = may === true || closed !== undefined ? undefined : may;
  const { refused } = acting;
  const sending = acting.sending === "say";
  const draft = useDraftWorker(to, sending);
  return {
    to,
    workers,
    onTo: (name) => onChoice({ ...choice, worker: name }),
    when: when && {
      ...when,
      onChange: when.choice
        ? (into) => onChoice({ ...choice, held: !into })
        : undefined,
    },
    keep: taskDraft(task, "say", draft.worker),
    onSend: () => {
      draft.onSend();
      const act = { act: "say", to, text } as const;
      // The log says what the switch said, and nothing where there was nothing to choose.
      const way = when?.into === true ? "into-turn" : "after-turn";
      acting.give(when?.choice === true ? { ...act, way } : act, props.onSent);
    },
    sending,
    off: closed !== undefined || may !== true,
    children: (
      <>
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
            command={sayCommand(
              task.id,
              to,
              text,
              when?.choice === true && held,
            )}
          />
        )}
      </>
    ),
  };
}

/** The words in the box, and the worker they were begun for while the task went on. */
interface Words {
  readonly text: string;
  readonly begunFor: string | undefined;
}
const NO_WORDS: Words = { text: "", begunFor: undefined };

/** Of a task that has ended: whose words from before its end are kept, as after a reload. */
function keptFor(task: TaskData, { workers }: MessagesData) {
  if (!hasEnded(task) || hasDraft(taskDraft(task, "reopen"))) return undefined;
  return workers.find(({ name }) => hasDraft(taskDraft(task, "say", name)))
    ?.name;
}

/**
 * One box, whether the task goes on or has ended: what is written in it stays when the task ends
 * meanwhile, and so does what the server said of the words it did not take.
 */
function Box(props: BoxProps) {
  const { task, messages, now, choice, onChoice } = props;
  const [{ text, begunFor }, setWords] = useState<Words>(() => ({
    text: "",
    begunFor: keptFor(task, messages),
  }));
  const acting = useTaskAct(task, "here");
  const lookOf = useWorkerLooks(task.factory.id);
  const written = { acting, text, onSent: () => setWords(NO_WORDS) };
  const say = useSayBox({ ...props, ...written });
  const onText = (next: string) =>
    setWords((was) => {
      if (next === "") return NO_WORDS;
      const isBegun = was.text === "" && !hasEnded(task);
      return { text: next, begunFor: isBegun ? say.to : was.begunFor };
    });
  const ended = useEndedBox({
    task,
    messages,
    chosen: choice.worker,
    onChoose: (worker) => onChoice({ ...choice, worker }),
    begunFor,
    ...written,
  });
  const { workers, ...box } = hasEnded(task) ? ended : say;
  return (
    <ReplyForm
      {...box}
      workers={workers.map((one) => ({
        ...one,
        working: one.state === "working",
        doing: doingWords(one, now),
      }))}
      lookOf={lookOf}
      text={text}
      onText={onText}
    />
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
