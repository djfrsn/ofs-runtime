/**
 * The button that retries a failed or cancelled task: on the task's own page, and for a failed one in
 * its row of the Dashboard.
 */
import type { ReactNode } from "react";
import { ActButton, type Asked, type TaskActing } from "./act.tsx";
import { retryCommand } from "./commands.ts";

/** What a delegate is asked before a retry. A person's goes at once. */
const retryAsk = (cancelled: boolean): Asked => ({
  title: "Retry this task?",
  description: `It goes on from the step ${cancelled ? "it was cancelled in" : "that failed"}.`,
  words: {
    label: "Note (optional)",
    hint: "Kept in the task's log with the retry.",
    missing: undefined,
    // The most the server reads (`src/app/act.ts`).
    most: 100_000,
    act: (note) => ({ act: "retry", note }),
  },
});

/**
 * What `ofs retry` does, by a click. Whether this session may is asked of the server for this task
 * (`useTaskAct`); one that may not gets the command, with the reason.
 */
export const RetryButton = (props: {
  /** The id of a task that failed or was cancelled: `ofs retry` takes no other. */
  readonly task: string;
  /** It was cancelled, and did not fail: the question to a delegate says so. */
  readonly cancelled?: boolean;
  readonly acting: TaskActing;
  readonly text: ReactNode;
  readonly look?: "primary" | "secondary";
  readonly icon?: ReactNode;
  readonly size?: "small";
  /** Which task it is about, where several have such a button. */
  readonly about?: string;
}) => (
  <ActButton
    acting={props.acting}
    act={{ act: "retry" }}
    look={props.look ?? "secondary"}
    icon={props.icon}
    size={props.size}
    text={props.text}
    about={props.about}
    title="Retry the task"
    command={retryCommand(props.task)}
    ask={
      props.acting.delegate === undefined
        ? undefined
        : retryAsk(props.cancelled ?? false)
    }
  />
);
