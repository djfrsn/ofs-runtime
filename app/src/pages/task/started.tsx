/** Who or what started a task, on its page: after its state, and among its facts. */
import type { ReactNode } from "react";
import { startWord } from "../../data/start.ts";
import { StarterChip, StartName } from "../../kit/start-mark.tsx";
import type { TaskData } from "./reads.ts";

/** After its state: a person, an agent or an automation; how is said on hover and focus. */
export function StartedChip({ task }: { readonly task: TaskData }) {
  const start = startWord(task.startedBy);
  return start === undefined ? null : <StarterChip start={start} />;
}

/** Who started it, by their name; undefined where its log does not say who it was. */
export function startedBy({ startedBy: from }: TaskData): ReactNode {
  const start = startWord(from);
  if (start === undefined) return undefined;
  if (from?.kind === "manual" && from.by === undefined) return undefined;
  return <StartName start={start} />;
}
