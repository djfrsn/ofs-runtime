/** How a task began, on its page: after its state, and as the words under its name. */
import { Chip } from "../../kit/pill.tsx";
import type { TaskData } from "./reads.ts";
import { ago, startedByWords } from "./words.ts";

/** How it began, after its state: by hand, or the automation that asked for it. */
export function StartedChip({ task }: { readonly task: TaskData }) {
  const { startedBy } = task;
  if (startedBy === undefined) return null;
  return startedBy.kind === "manual" ? (
    <Chip text="Manual" detail="Started by hand" />
  ) : (
    <Chip
      text={startedBy.automation}
      detail={`Started by the poll trigger ${startedBy.automation} for ${startedBy.key}`}
    />
  );
}

/** One quiet line after the marks: who started it and when, and when it finished. */
export function startedWords(task: TaskData, now: string): string {
  const who = startedByWords(task);
  const began = task.status === "queued" ? "Queued" : "Started";
  return [
    who === undefined ? began : `Started by ${who}`,
    ago(task.createdAt, now),
    task.status === "completed" && task.finishedAt !== undefined
      ? `finished ${ago(task.finishedAt, now)}`
      : undefined,
  ]
    .filter((part) => part !== undefined)
    .join(" · ");
}
