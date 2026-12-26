/** How a task began, on its page: after its state, and as the words under its name. */
import type { ReactNode } from "react";
import { startWord } from "../../data/start.ts";
import { StartChip, StartName } from "../../kit/start-mark.tsx";
import type { TaskData } from "./reads.ts";
import { ago } from "./words.ts";

/** How it began, after its state: by a person, by an agent, or the automation that asked for it. */
export function StartedChip({ task }: { readonly task: TaskData }) {
  const start = startWord(task.startedBy);
  return start === undefined ? null : <StartChip start={start} />;
}

/** Who started it, by their name; undefined where its log does not say who it was. */
export function startedBy({ startedBy: from }: TaskData): ReactNode {
  const start = startWord(from);
  if (start === undefined) return undefined;
  if (from?.kind === "manual" && from.by === undefined) return undefined;
  return <StartName start={start} />;
}

/** One quiet line after the marks: who started it and when, and when it finished. */
export function startedLine(task: TaskData, now: string): ReactNode {
  const who = startedBy(task);
  const began = task.status === "queued" ? "Queued" : "Started";
  const when = [
    ago(task.createdAt, now),
    task.status === "completed" && task.finishedAt !== undefined
      ? `finished ${ago(task.finishedAt, now)}`
      : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
  return (
    <>
      {who === undefined ? began : <>Started by {who}</>} · {when}
    </>
  );
}
