/**
 * The types of the guard by result (285): the state of a task's git worktrees before a
 * turn that may not change them, what such a turn changed, and the event that records it.
 */
import type { TurnKind } from "../model/types.js";
import type { TextRef } from "./events.js";

/**
 * One git worktree of a task as it was before a turn. Carried by `turn.started`, so the state to
 * put back survives a crash of the runtime during the turn.
 */
export interface TreeSnapshot {
  /** `owner/name` of the repository (empty when the provider names none). */
  repository: string;
  /** Folder of the worktree, relative to the task's workspace folder. */
  dir: string;
  /** The commit HEAD was on; null when the worktree had none. */
  head: string | null;
  /** The branch HEAD was on; null when HEAD was detached. */
  branch: string | null;
  /**
   * Only when the worktree had changes (tracked or untracked, not ignored): the git tree object of
   * its whole content, and of its index. Absent: the worktree was exactly `head`.
   */
  tree?: string;
  index?: string;
}

/** What a turn changed in one worktree. */
export interface TreeChange {
  repository: string;
  dir: string;
  headBefore: string | null;
  headAfter: string | null;
  branchBefore: string | null;
  branchAfter: string | null;
  /** The paths that differ from the state before the turn (at most 100). */
  files: string[];
  fileCount: number;
  /** `git diff --binary` from the state before the turn to the state after it. */
  patch: string;
}

/** One worktree in a `turn.changes_undone` event: the change, its patch kept as a blob. */
interface UndoneTree extends Omit<TreeChange, "patch"> {
  patch: TextRef;
}

/**
 * A turn that may not change the task's worktrees (an edge or gate turn, or the turn of a review
 * stage or of a delivering stage) changed one: the change is kept and the worktree is put back as
 * it was before the turn. The worker, adapter, model and stage are the envelope's.
 */
export interface TurnChangesUndonePayload {
  kind: TurnKind;
  /** True for a turn of a review stage. */
  review: boolean;
  /** True for a turn of a delivering stage (`x-ofs.deliver`). */
  deliver?: boolean;
  sessionKey: string;
  attempt: number;
  visit?: number;
  /**
   * True when the change was found before the next turn of the task: the runtime stopped, or
   * putting back failed, after the turn changed the worktree.
   */
  interrupted: boolean;
  /** The worktrees the turn changed. The event is written before they are put back. */
  trees: UndoneTree[];
}

/** The payloads of the events of this module, by type (part of `PayloadMap`). */
export interface TurnGuardPayloadMap {
  "turn.changes_undone": TurnChangesUndonePayload;
}
