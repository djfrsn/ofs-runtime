/**
 * Starting a task on top of another task (`ofs run --onto`, the `onto` field of the MCP tool
 * `start_task`): what the runtime refuses, and the parent it records when it accepts
 * (docs/delivery.md).
 *
 * The parent reaches this module as a **task id**: a caller may name it by a ticket key, which
 * `src/runtime/api.ts` resolves in the factory the task starts in (decision D-key-2). Its branch is
 * read from the parent's own `workspace.prepared` event, never from a branch name a caller types
 * and never from a file an agent can write (decision 307, the rule of decision 235).
 */
import type { PreparedRepo, TaskStatusValue } from "../exec/events.js";
import type { TaskOnto } from "./stack-types.js";

/** A factory as a refusal names it. */
interface FactoryName {
  id: string;
  name: string;
}

/** What the runtime knows about the task a caller asked to start on top of. */
export interface OntoAsk {
  /** The task id the caller gave. */
  parent: string;
  /** The factory the new task would start in. */
  factory: FactoryName;
  /** The factory the parent task belongs to; absent when no registered factory holds it. */
  parentFactory?: FactoryName | undefined;
  /** The parent's status, when it was found. */
  status?: TaskStatusValue | undefined;
  /** The worktrees the parent's log records (`workspace.prepared`), when it was found. */
  repos?: readonly PreparedRepo[] | undefined;
  /** The stage the caller asked the new task to start at (`--stage`), when it asked for one. */
  entryStage?: string | undefined;
}

/** The parent of a task started with `--onto`, or the usage error that refuses it. */
export type OntoResolution = { onto: TaskOnto } | { refused: string };

/**
 * Whether a task may be started on top of `ask.parent`, and the parent to record when it may.
 * Each refusal says which rule it is: they are usage errors (exit 2, an error result for
 * `start_task`) and happen before the task exists.
 */
export function resolveOnto(ask: OntoAsk): OntoResolution {
  const { parent } = ask;
  if (ask.entryStage !== undefined) {
    return {
      refused: `--onto and --stage cannot be given together: a task on top of ${parent} has its workspace prepared from that task's branch before any stage runs, so it starts at the blueprint's start, not at stage ${ask.entryStage}`,
    };
  }
  if (ask.parentFactory === undefined) {
    return {
      refused: `no task ${parent} on this machine: --onto names the task this one starts on top of, by its task id`,
    };
  }
  if (ask.parentFactory.id !== ask.factory.id) {
    return {
      refused: `task ${parent} is a task of factory ${ask.parentFactory.name} (${ask.parentFactory.id}), and this task starts in ${ask.factory.name} (${ask.factory.id}): a task can only start on top of a task of the same factory`,
    };
  }
  if (ask.status === "failed" || ask.status === "cancelled") {
    return {
      refused: `task ${parent} ${ask.status}, so its branch is not work to build on: start the task on top of a task that is still running or that completed, or run it on its own`,
    };
  }
  const repos = ask.repos ?? [];
  const [only] = repos;
  if (only === undefined || repos.length !== 1) {
    return {
      refused: `task ${parent} has ${repos.length} git worktree(s) in its log, and a task on top of another is prepared from the one branch of its parent: --onto needs a parent whose workspace is a single git worktree`,
    };
  }
  return { onto: { task: parent, branch: only.branch } };
}
