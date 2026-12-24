/**
 * A person's commands for a task, given from its page: cancel, retry, resolve, the answer to a
 * near match (`looks-finished.tsx`), accepting a change of its factory, and a message to a worker (`reply.tsx`). Whether the session may give them is asked of the server, never guessed;
 * one that may not has the command to copy in its place, with the server's reason. After a command
 * the server took, the page reads the task again and shows what that read says.
 */
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import {
  ActRefused,
  sendTaskAct,
  type TaskAct,
  type TaskCommand,
  type TaskRights,
  taskRightsQuery,
} from "../../data/acts.ts";
import { Button } from "../../kit/button.tsx";
import { ActRefused as Refused } from "../../kit/gate-card.tsx";
import { Dialog, DialogClose } from "../../kit/overlay.tsx";
import { useToast } from "../../kit/toast.tsx";
import { useServices } from "../../shell/services.ts";
import { cancelCommand, START_COMMAND } from "./commands.ts";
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
  /** The command that is being given, from the click until the task has been read again. */
  readonly sending: Kind | undefined;
  /** What the server said of the last command, when it did not take it. */
  readonly refused: ActRefused | undefined;
  /** Gives it; `taken` runs once the server took it and the task has been read again. */
  readonly give: (act: Given, taken?: () => void) => void;
}

const DONE = {
  cancel: "cancelled",
  retry: "retried",
  resolve: "marked resolved",
  confirm: "marked finished",
  refuse: "answered",
  accept: "continued",
  say: "written to",
} satisfies Record<Kind, string>;

/** What is asked before a task is cancelled. */
export const CANCEL_ASK = {
  title: "Cancel this task?",
  description:
    "It ends where it is and is not started again. Its commits stay on its branch, and its end stays in the log.",
};

/** In place of the server's reason, where it could not be asked what the session may do. */
const NOT_SAID = "The server did not say what this page may do here";

const rightOf = (rights: TaskRights | undefined, kind: Kind) => {
  if (rights === undefined) return undefined;
  const right = kind === "accept" ? rights.accept : rights.person;
  return right.may ? true : right.reason;
};

export function useTaskAct(
  task: TaskData,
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
  const reread = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: ["task", task.id] }),
      client.invalidateQueries({ queryKey: ["task-rights", task.id] }),
      client.invalidateQueries({ queryKey: ["overview"] }),
    ]);
  const giving = useMutation({
    mutationFn: (act: Given) =>
      sendTaskAct({ ask, send, client }, task.id, act),
    onSuccess: ({ runnerAlive }, { act }) => {
      // A task that goes on needs a runner; one that was ended or settled does not.
      if (!runnerAlive && (act === "retry" || act === "accept"))
        toast({
          state: "warn",
          word: "Recorded",
          title: "No runner is alive",
          description: `The task goes on when one starts: ${START_COMMAND}.`,
          id: `${act}-${task.id}`,
        });
      return reread();
    },
    onError: (refused, { act }) => {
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
      return reread();
    },
  });
  const failed = giving.error;
  return {
    // A server that does not say leaves the command to copy, as for a session that may not.
    may: (kind) =>
      rights.data === undefined && rights.isError
        ? NOT_SAID
        : rightOf(rights.data, kind),
    // Until the task has been read again: the mutation ends only when that read has.
    sending: giving.isPending ? giving.variables.act : undefined,
    refused:
      failed === null ||
      refusals === "toast" ||
      (refusals === "under" && failed instanceof ActRefused && failed.gone)
        ? undefined
        : failed instanceof ActRefused
          ? failed
          : new ActRefused("The command could not be sent."),
    give: (act, taken) => giving.mutate(act, { onSuccess: () => taken?.() }),
  };
}

const ENDED = new Set(["completed", "failed", "cancelled"]);

/**
 * Cancel, in the head of a task that has not ended and is not held (a held task has it in its
 * card). No board draws it: it is the quiet button at the end of the line of the task's state.
 */
export function HeadCancel({ task }: { readonly task: TaskData }) {
  const acting = useTaskAct(task, "toast");
  if (ENDED.has(task.status) || (task.holds?.length ?? 0) > 0) return null;
  return (
    <ActButton
      acting={acting}
      act={{ act: "cancel" }}
      look="ghost"
      text="Cancel task"
      title="Cancel the task"
      command={cancelCommand(task.id)}
      ask={CANCEL_ASK}
    />
  );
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

/**
 * A button that gives a command. For a session that may not, it shows the command to copy, with
 * the server's reason; it is off until the server has said which. With `ask`, it asks once before
 * it acts.
 */
export function ActButton(props: {
  readonly acting: TaskActing;
  readonly act: Given;
  readonly text: string;
  readonly look?: "primary" | "secondary" | "ghost";
  readonly icon?: ReactNode;
  /** Over the command, for a session that may not give it. */
  readonly title: string;
  readonly command: string;
  /** What is asked before a command that is not taken back: the question and what follows. */
  readonly ask?: { readonly title: string; readonly description: string };
}) {
  const { acting, act, text, look = "secondary", icon, ask } = props;
  const may = acting.may(act.act);
  // Until the server has said what the session may do, it is off and says nothing: a click then
  // would open the command of a session that may not, under a person who may.
  if (may === undefined)
    return (
      <Button look={look} aria-disabled>
        {icon}
        {text}
      </Button>
    );
  if (may !== true)
    return (
      <CommandButton
        look={look}
        icon={icon}
        text={text}
        title={props.title}
        about={`${may.replace(/\.$/, "")}. ${IN_TERMINAL}`}
        command={props.command}
      />
    );
  const busy = acting.sending !== undefined;
  const button = (onClick?: () => void) => (
    <Button
      look={look}
      loading={acting.sending === act.act}
      loadingLabel="Sending"
      aria-disabled={busy || undefined}
      onClick={busy ? undefined : onClick}
    >
      {icon}
      {text}
    </Button>
  );
  if (ask === undefined || busy) return button(() => acting.give(act));
  return (
    <Dialog
      trigger={button()}
      title={ask.title}
      description={ask.description}
      actions={
        <>
          <DialogClose>
            <Button>Not now</Button>
          </DialogClose>
          <DialogClose>
            <Button look="primary" onClick={() => acting.give(act)}>
              {text}
            </Button>
          </DialogClose>
        </>
      }
    />
  );
}
