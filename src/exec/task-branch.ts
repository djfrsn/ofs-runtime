/**
 * The name of a task's branch. A task that carries a ticket key carries it in the branch name
 * (`ofs/<key>-<task id>`), so the branch and its pull request can be recognised on the forge by
 * the slice of the plan they belong to; a task without a key is on `ofs/<task id>`
 * (decision 404).
 *
 * The name is chosen **once, when the task is created**, and written into its `task.created`
 * event. A task created before this version has no name in its log and is on `ofs/<task id>`,
 * key or no key, however long after the change its workspace is first prepared. Once the
 * workspace exists, the name its `workspace.prepared` event records wins over everything: every
 * later reader — cleaning, `--onto`, the delivery, `ofs show`'s hint — takes it from there and
 * never builds it again.
 */
import { isTicketKey } from "../deliver/tracker.js";
import type { OfsEvent } from "./events.js";

/**
 * The branch a task's worktrees are put on. The key is checked again here: a key that does not
 * fit the pattern (a log written by another version) is left out rather than put into a ref. The
 * pattern is what makes the name one git accepts on every platform — no leading dot, no `..`, and
 * no Windows device name before a dot (decision 402).
 */
export function taskBranchName(taskId: string, ticket?: string): string {
  return ticket !== undefined && isTicketKey(ticket)
    ? `ofs/${ticket}-${taskId}`
    : `ofs/${taskId}`;
}

/**
 * The branch of a task started for an item its runtime claimed (docs/execution.md, "Work sources
 * and the claim"): the item's ticket and nothing of this machine, so every runtime that starts a
 * task for the item pushes the same ref, and the forge refuses the second one's commits.
 */
export function claimedBranchName(ticket: string): string {
  return `ofs/${ticket}`;
}

/**
 * The branch name the task's `task.created` records, or undefined for a task created before this
 * version. A provider that makes branches then falls back to `taskBranchName(taskId)`, which is
 * the name every task had before the key went into it.
 */
export function taskCreatedBranch(
  events: readonly OfsEvent[],
): string | undefined {
  for (const event of events)
    if (event.type === "task.created") return event.payload.branch;
  return undefined;
}
