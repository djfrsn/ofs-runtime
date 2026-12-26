/**
 * What somebody did who stepped into a task, by its kind: the same words on the card among what
 * happened and in the log of events.
 */
import type { RecordIconName } from "../../kit/record-icon.tsx";

export interface StepInSays {
  readonly title: string;
  readonly icon: RecordIconName;
}

/** What each kind did, and its mark. */
const KINDS = new Map<string, StepInSays>([
  ["take", { title: "Took the work over", icon: "hand" }],
  ["push", { title: "Pushed to the task's branch", icon: "send" }],
  ["merge", { title: "Merged it by hand", icon: "merge" }],
  ["rerun", { title: "Reran its checks", icon: "again" }],
  // The log says that the machine's config changed, and not which setting or for which task.
  ["config", { title: "Changed the machine's config", icon: "runtime" }],
  ["worktree", { title: "Changed files in its worktree", icon: "file" }],
  ["note", { title: "Note", icon: "edit" }],
  ["retry", { title: "Retried the task", icon: "play" }],
  ["reopen", { title: "Opened the task again", icon: "again" }],
  ["cancel", { title: "Cancelled the task", icon: "cross" }],
  ["pause", { title: "Paused the task", icon: "hand" }],
  ["stop", { title: "Stopped the task", icon: "hand" }],
  ["resume", { title: "Resumed the task", icon: "play" }],
]);

/** Nothing for a kind that is newer than the page. */
export const stepInSays = (kind: string) => KINDS.get(kind);

/** A kind the page does not know. */
export const STEPPED_IN: StepInSays = { title: "Stepped in", icon: "hand" };
