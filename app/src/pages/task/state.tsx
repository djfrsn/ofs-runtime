/** What several parts of a task's page say alike: its state as a pill, and a command behind a button. */
import type { ReactNode } from "react";
import { isPaused, PAUSED } from "../../data/doing.ts";
import { Button } from "../../kit/button.tsx";
import { Command } from "../../kit/command.tsx";
import { Popover } from "../../kit/overlay.tsx";
import { StatusPill } from "../../kit/pill.tsx";
import { PlainPill } from "../../kit/record.tsx";
import type { State } from "../../kit/state-mark.tsx";
import { Text } from "../../kit/text.tsx";
import { isStarting } from "./path.ts";
import type { TaskData } from "./reads.ts";

/** The mark of a state and its word; `none` is a state that has no mark. */
interface PillWords {
  readonly state: State | "none";
  readonly word: string;
  /** What the word means, as its title. */
  readonly detail?: string;
}

/** The first characters of a digest, as the design writes one. */
export const short = (digest: string | undefined) => (digest ?? "").slice(0, 6);

/** The state of a task as a pill: its mark, and its word. */
function pillOf(task: TaskData): PillWords {
  if ((task.holds?.length ?? 0) > 0 && !task.finishedAt)
    return { state: "held", word: "Held" };
  if (isPaused(task)) return { state: "none", ...PAUSED };
  if (isStarting(task)) return { state: "run", word: "Starting" };
  switch (task.status) {
    case "waiting_gate":
      return { state: "warn", word: "Waiting on you" };
    case "failed":
      return { state: "fail", word: "Failed" };
    case "completed":
      return { state: "ok", word: "Completed" };
    case "running":
      return { state: "run", word: "Running" };
    case "waiting_retry":
      return { state: "run", word: "Waiting to run again" };
    case "queued":
      return { state: "none", word: "Queued" };
    case "cancelled":
      return { state: "none", word: "Cancelled" };
  }
}

function StatePill({ task }: { readonly task: TaskData }) {
  const { state, word, detail } = pillOf(task);
  if (state === "none")
    return (
      <PlainPill
        text={word}
        {...(detail !== undefined && { detail, icon: "power" })}
      />
    );
  return (
    <StatusPill
      state={state}
      word={word}
      bare={state === "warn"}
      {...(state === "fail" || state === "run" ? { mark: "dot" } : {})}
      live={state === "run" && task.turnInProgress?.runtimeAlive === true}
    />
  );
}

/**
 * How the task stands, as pills. A task a person landed says that in place of its status, and with
 * `commit` the commit they named; one the runner found landed keeps its status and is resolved.
 */
export function EndPills(props: {
  readonly task: TaskData;
  readonly commit?: boolean;
}) {
  const { task, commit = false } = props;
  const hand = task.finishedByHand;
  if (hand !== undefined) {
    const code = commit ? hand.commit?.slice(0, 7) : undefined;
    return (
      <PlainPill
        good
        icon="hand"
        text={code === undefined ? "Finished by hand" : "Finished by hand ·"}
        code={code}
        detail="A person landed the work: it counts as finished, with help"
      />
    );
  }
  return (
    <>
      <StatePill task={task} />
      {task.nearMatch !== undefined && (
        <>
          {" "}
          <PlainPill
            good
            text="Looks finished"
            detail="A commit holds most of this task's work: say whether it is that work"
          />
        </>
      )}
      {task.resolved !== undefined && (
        <>
          {" "}
          <PlainPill icon="check" text="Resolved" />
        </>
      )}
    </>
  );
}

/** A button that shows the command which does what its words say. */
export const CommandButton = (props: {
  readonly text: ReactNode;
  readonly look?: "primary" | "secondary" | "ghost";
  readonly size?: "small" | undefined;
  readonly icon?: ReactNode;
  /** After its text, for who does not see where it stands. */
  readonly spoken?: string | undefined;
  readonly title: string;
  readonly about: string;
  readonly command: string;
}) => (
  <Popover
    title={props.title}
    trigger={
      <Button look={props.look ?? "secondary"} size={props.size}>
        {props.icon}
        {props.text}
        {props.spoken !== undefined && (
          <span className="kit-spoken">: {props.spoken}</span>
        )}
      </Button>
    }
  >
    <Text text={props.about} />
    <Command command={props.command} />
  </Popover>
);

export const IN_TERMINAL = "In your terminal:";
