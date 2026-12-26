/**
 * A person's commands for a task, given from its page: cancel, pause, stop and resume (`pause.tsx`), retry, resolve, the answer to a
 * near match (`looks-finished.tsx`), accepting a change of its factory, a message to a worker
 * (`reply.tsx`), and a new name (`rename.tsx`). Whether the session, a person's or a delegate's, may give each of them is asked of
 * the server, never guessed; one that may not has the command to copy in its place, with the
 * server's reason. After a command the server took, the page reads the task again and shows what
 * that read says.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  type MouseEventHandler,
  type ReactElement,
  type ReactNode,
  useState,
} from "react";
import {
  ActRefused,
  sendTaskAct,
  sessionQuery,
  type TaskAct,
  type TaskCommand,
  type TaskRights,
  taskRightsQuery,
} from "../../data/acts.ts";
import { Button } from "../../kit/button.tsx";
import { clearDraft } from "../../kit/draft.ts";
import { TextArea } from "../../kit/field.tsx";
import { ActRefused as Refused, OffButton } from "../../kit/gate-card.tsx";
import { Dialog, DialogClose } from "../../kit/overlay.tsx";
import { useToast } from "../../kit/toast.tsx";
import { useServices } from "../../shell/services.ts";
import { cancelCommand, START_COMMAND } from "./commands.ts";
import { taskDraft } from "./drafts.ts";
import type { TaskData } from "./reads.ts";
import { CommandButton, IN_TERMINAL } from "./state.tsx";

type Kind = TaskAct["act"];
/** A command without the task, which the page knows. */
type Given = TaskCommand;

export interface TaskActing {
  /**
   * Undefined while the server is asked; else true, or why this session may not give `kind`
   * (that the server did not say, where it did not).
   */
  readonly may: (kind: Kind) => true | string | undefined;
  /** Whether the server said that a person is at the page. */
  readonly person: boolean;
  /** The delegate the page acts as; undefined for anybody else. */
  readonly delegate: string | undefined;
  /** The name of the draft of the words that go with a command. */
  readonly draftOf: (kind: Kind) => string;
  /** The command that is being given, from the click until the task has been read again. */
  readonly sending: Kind | undefined;
  /** What the server said of the last command, when it did not take it. */
  readonly refused: ActRefused | undefined;
  /** Which command that was. */
  readonly refusedAct: Kind | undefined;
  /** Gives it; `taken` runs once the server took it and the task has been read again. */
  readonly give: (
    act: Given,
    taken?: () => void,
    /** The draft of its words, where that is not the one of the command. */
    draft?: string,
  ) => void;
}

const DONE = {
  cancel: "cancelled",
  pause: "paused",
  stop: "stopped",
  resume: "resumed",
  retry: "retried",
  reopen: "opened again",
  resolve: "marked resolved",
  confirm: "marked finished",
  refuse: "answered",
  accept: "moved to the present files",
  say: "written to",
  rename: "renamed",
} satisfies Record<Kind, string>;

/** In place of the server's reason, where it could not be asked what the session may do. */
const NOT_SAID = "The server did not say what this page may do here";

const rightOf = (rights: TaskRights | undefined, kind: Kind) => {
  if (rights === undefined) return undefined;
  const right = rights[kind];
  return right.may ? true : right.reason;
};

export function useTaskAct(
  /** Which task it is: all a list of tasks has of one too. */
  task: Pick<TaskData, "id"> & { readonly factory: { readonly id: string } },
  /**
   * Where a refusal is said: under the buttons, or in a toast where there is no place under them.
   * Under buttons that go when the task is not as the page showed it, that refusal is a toast too;
   * `here` is a place that stays.
   */
  refusals: "under" | "toast" | "here" = "under",
): TaskActing {
  const { ask, send } = useServices();
  const client = useQueryClient();
  const toast = useToast();
  const rights = useQuery(taskRightsQuery(ask, task.factory.id, task.id));
  const acts = useQuery(sessionQuery(ask)).data?.acts;
  const reread = (act: Kind) =>
    Promise.all([
      // The name is also in the lists of tasks: the page of them, and the sidebar's.
      ...(act === "rename"
        ? [
            client.invalidateQueries({ queryKey: ["tasks"] }),
            client.invalidateQueries({ queryKey: ["frame"] }),
          ]
        : []),
      client.invalidateQueries({ queryKey: ["task", task.id] }),
      client.invalidateQueries({ queryKey: ["task-rights", task.id] }),
      client.invalidateQueries({ queryKey: ["overview"] }),
    ]);
  const giving = useMutation({
    // The draft is named at the click: the page may show another task when the server answers.
    mutationFn: ({
      given,
    }: {
      readonly given: Given;
      readonly draft: string;
    }) => sendTaskAct({ ask, send, client }, task.id, given),
    onSuccess: ({ runnerAlive }, { given: { act }, draft }) => {
      // Here and not in `taken`: that one is not called when the page has gone on meanwhile.
      clearDraft(draft);
      // A task that goes on needs a runner; one that was ended or settled does not.
      if (
        !runnerAlive &&
        (act === "retry" ||
          act === "accept" ||
          act === "reopen" ||
          act === "resume")
      )
        toast({
          state: "warn",
          word: "Recorded",
          title: "No runner is alive",
          description: `The task goes on when one starts: ${START_COMMAND}.`,
          id: `${act}-${task.id}`,
        });
      return reread(act);
    },
    onError: (refused, { given: { act } }) => {
      // The task is not as the page showed it any more: the reason is said where it stays.
      if (
        refused instanceof ActRefused &&
        (refusals === "toast" || (refused.gone && refusals === "under"))
      )
        toast({
          state: "fail",
          word: "Not done",
          title: `The task was not ${DONE[act]}`,
          description: refused.message,
          id: `refused-${act}-${task.id}`,
        });
      return reread(act);
    },
  });
  const failed = giving.error;
  return {
    // A server that does not say leaves the command to copy, as for a session that may not.
    may: (kind) =>
      rights.data === undefined && rights.isError
        ? NOT_SAID
        : rightOf(rights.data, kind),
    person: acts?.kind === "person",
    delegate: acts?.kind === "delegate" ? acts.name : undefined,
    draftOf: (kind) => taskDraft(task, kind),
    // Until the task has been read again: the mutation ends only when that read has.
    sending: giving.isPending ? giving.variables.given.act : undefined,
    refused:
      failed === null ||
      refusals === "toast" ||
      (refusals === "under" && failed instanceof ActRefused && failed.gone)
        ? undefined
        : failed instanceof ActRefused
          ? failed
          : new ActRefused("The command could not be sent."),
    refusedAct: failed === null ? undefined : giving.variables?.given.act,
    give: (
      given,
      taken,
      draft = taskDraft(
        task,
        given.act,
        given.act === "say" ? given.to : undefined,
      ),
    ) => giving.mutate({ given, draft }, { onSuccess: () => taken?.() }),
  };
}

/**
 * Cancels a task once it was asked for, with the reason where one is written. A delegate writes
 * one: whoever it acts for reads in the log why their work was stopped.
 */
export function CancelButton(props: {
  readonly task: TaskData;
  readonly acting: TaskActing;
}) {
  const { task, acting } = props;
  const optional = acting.person;
  return (
    <ActButton
      // A reason is of its task: the page of another one starts without it.
      key={task.id}
      acting={acting}
      act={{ act: "cancel" }}
      look="ghost"
      text="Cancel task"
      title="Cancel the task"
      command={cancelCommand(task.id)}
      ask={{
        title: "Cancel this task?",
        description:
          "It ends where it is, and goes on only if it is retried. Its commits stay on its branch, and its end stays in the log.",
        words: {
          label: optional ? "Reason (optional)" : "Reason (required)",
          hint: "Kept in the task's log with the cancel.",
          missing: optional ? undefined : "Write a reason first",
          // The most the server reads (`src/app/act.ts`).
          most: 2000,
          act: (reason) => ({ act: "cancel", reason }),
        },
      }}
    />
  );
}

const ENDED = new Set(["completed", "failed", "cancelled"]);

/** Whether nothing more is done for the task unless a person says so. */
export const hasEnded = ({ status }: TaskData) => ENDED.has(status);

/**
 * Cancel, in the head of a task that has not ended. No board draws it: it is the quiet button at
 * the end of the line of the task's state.
 */
export function HeadCancel({ task }: { readonly task: TaskData }) {
  const acting = useTaskAct(task, "toast");
  if (hasEnded(task)) return null;
  return <CancelButton task={task} acting={acting} />;
}

/** What the server said of a command it did not take, under what the command was given from. */
export const TaskActRefused = ({ acting }: { readonly acting: TaskActing }) =>
  acting.refused === undefined ? null : (
    <Refused
      label="The command was not given"
      title="Nothing was changed"
      reason={acting.refused.message}
      command={acting.refused.command}
    />
  );

/** What is asked before a command: the question, what follows, and the words that go with it. */
export interface Asked {
  readonly title: string;
  readonly description: string;
  readonly words?: {
    readonly label: string;
    readonly hint: string;
    /** Why the command cannot be given without them, where it cannot. */
    readonly missing: string | undefined;
    readonly most: number;
    /** The command with them; without any it is given as it is. */
    readonly act: (words: string) => Given;
  };
}

/** The question a command is asked in, opened by its button, which keeps what was written. */
function AskedFirst(props: {
  readonly written: string;
  readonly write: (written: string) => void;
  readonly acting: TaskActing;
  readonly act: Given;
  readonly ask: Asked;
  readonly text: ReactNode;
  readonly trigger: ReactElement;
}) {
  const { acting, ask, text, written, write } = props;
  const { words } = ask;
  const said = written.trim();
  const missing = said === "" ? words?.missing : undefined;
  const act = words === undefined || said === "" ? props.act : words.act(said);
  return (
    <Dialog
      trigger={props.trigger}
      title={ask.title}
      description={ask.description}
      actions={
        <>
          <DialogClose>
            <Button>Not now</Button>
          </DialogClose>
          {missing === undefined ? (
            <DialogClose>
              <Button
                look="primary"
                onClick={() => acting.give(act, () => write(""))}
              >
                {text}
              </Button>
            </DialogClose>
          ) : (
            <OffButton look="primary" text={text} why={missing} />
          )}
        </>
      }
    >
      {words !== undefined && (
        <TextArea
          label={words.label}
          hint={words.hint}
          rows={2}
          maxLength={words.most}
          keep={acting.draftOf(props.act.act)}
          value={written}
          onChange={(event) => write(event.target.value)}
        />
      )}
    </Dialog>
  );
}

/**
 * A button that gives a command. For a session that may not, it shows the command to copy, with
 * the server's reason; it is off until the server has said which. With `ask`, it asks once before
 * it acts, and keeps the words written there until the server took the command: a button that takes
 * words has the id of its task as its `key`, or is in a part that has (`LooksFinishedOver`).
 */
export function ActButton(props: {
  readonly acting: TaskActing;
  readonly act: Given;
  readonly text: ReactNode;
  readonly look?: "primary" | "secondary" | "ghost";
  readonly icon?: ReactNode;
  /** `small` in a row of a list, where `about` says which row's it is to who does not see it. */
  readonly size?: "small" | undefined;
  readonly about?: string | undefined;
  /** Over the command, for a session that may not give it. */
  readonly title: string;
  readonly command: string;
  /** What is asked before a command that is not taken back, or that takes words. */
  readonly ask?: Asked | undefined;
}) {
  const { acting, act, text, look = "secondary", icon, ask, size } = props;
  const [written, write] = useState("");
  const may = acting.may(act.act);
  const label = (
    <>
      {icon}
      {text}
      {props.about !== undefined && (
        <span className="kit-spoken">: {props.about}</span>
      )}
    </>
  );
  // Until the server has said what the session may do, it is off and says nothing: a click then
  // would open the command of a session that may not, under a person who may.
  if (may === undefined)
    return (
      <Button look={look} size={size} aria-disabled>
        {label}
      </Button>
    );
  if (may !== true)
    return (
      <CommandButton
        look={look}
        size={size}
        icon={icon}
        text={text}
        spoken={props.about}
        title={props.title}
        about={`${may.replace(/\.$/, "")}. ${IN_TERMINAL}`}
        command={props.command}
      />
    );
  const busy = acting.sending !== undefined;
  const button = (onClick?: MouseEventHandler) => (
    <Button
      look={look}
      size={size}
      loading={acting.sending === act.act}
      loadingLabel="Sending"
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
    >
      {label}
    </Button>
  );
  // The second click of a double click is no second command: in a list whose row went with the
  // first, it would be given for the row that took its place.
  if (ask === undefined || busy)
    return button(({ detail }) => {
      if (detail < 2) acting.give(act);
    });
  return (
    <AskedFirst
      written={written}
      write={write}
      acting={acting}
      act={act}
      ask={ask}
      text={text}
      trigger={button()}
    />
  );
}
