/** What several parts of a task's page say alike: its state as a pill, and a command behind a button. */
import type { ReactNode } from "react";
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
}

/** The first characters of a digest, as the design writes one. */
export const short = (digest: string | undefined) => (digest ?? "").slice(0, 6);

export const READ_ONLY =
  "This page only reads. Run the command in a terminal on this machine; the task updates here when it is recorded.";

/** The state of a task as a pill: its mark, and its word. */
export function pillOf(task: TaskData): PillWords {
  if ((task.holds?.length ?? 0) > 0 && !task.finishedAt)
    return { state: "held", word: "Held" };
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

export function StatePill({ task }: { readonly task: TaskData }) {
  const { state, word } = pillOf(task);
  if (state === "none") return <PlainPill text={word} />;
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

/** A button that shows the command which does what its words say. */
export const CommandButton = (props: {
  readonly text: string;
  readonly look?: "primary" | "secondary" | "ghost";
  readonly icon?: ReactNode;
  readonly title: string;
  readonly about: string;
  readonly command: string;
}) => (
  <Popover
    title={props.title}
    trigger={
      <Button look={props.look ?? "secondary"}>
        {props.icon}
        {props.text}
      </Button>
    }
  >
    <Text text={props.about} />
    <Command command={props.command} />
  </Popover>
);

export const IN_TERMINAL = "In your terminal:";
