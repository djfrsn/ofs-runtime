/**
 * The events of a delivery and the record every reader of a task shows for it. Kept apart from
 * `src/exec/events.ts` so that file stays small; every type is documented in `docs/events.md`,
 * and what they mean in `docs/delivery.md`.
 *
 * Nothing here holds a remote URL: a URL can carry a credential, so a remote is named by its
 * repository (`owner/name`), its remote name in the checkout and its host.
 */
import type { SyncPayloadMap } from "./sync-types.js";

/** Why a delivery did not finish, as a reader can match on it (docs/delivery.md). */
export type DeliverCause =
  /** The task has no git worktree to push, or more than one. */
  | "no-worktree"
  /** The checkout has no remote the runtime can push to, or one that is another repository. */
  | "no-remote"
  /** No target branch: the stage names none and the remote says no default. */
  | "no-base"
  /** `git` or `gh` is not on this machine. */
  | "git-missing"
  | "gh-missing"
  /** `gh` is there but not signed in for the host of the remote. */
  | "not-signed-in"
  /** `gh` cannot reach the repository (unknown, no access, or no forge remote). */
  | "repository-unreachable"
  /** The remote refused the push as not fast-forward: the branch moved there. */
  | "remote-moved"
  /** The push failed for another reason. */
  | "push-failed"
  /** A `gh` command failed for another reason. */
  | "gh-failed"
  /** The stage's outputs do not carry the parts of the description an agent supplies. */
  | "bad-outputs"
  /** A key function the stage named is not in the delivered commit (docs/delivery.md). */
  | "bad-key-functions"
  /** The stage names an identity this machine does not declare (docs/config.md). */
  | "unknown-identity"
  /** The identity is declared and its source did not give a token. */
  | "identity-failed"
  /** The last look before the push found the target moved, or not mergeable: nothing is pushed. */
  | "target-moved"
  /** What would be published holds text of another task's log (docs/improve.md, "Loops that start tasks"). */
  | "log-text";

/** The stage visit and attempt a delivery belongs to. */
interface DeliverAt {
  visit: number;
  attempt: number;
}

/** The remote a delivery pushes to, as the log names it. */
export interface DeliverRemote {
  /** `owner/name` (with the forge when declared) of the repository the workspace record names. */
  repository: string;
  /** The remote's name in the task's checkout, usually `origin`. Never its URL. */
  remote: string;
  /** Host of the remote; absent when its URL is not a forge URL (a local path, say). */
  host?: string;
}

/**
 * Written in its own transaction right before the push, so a log that holds it without an end
 * says the runtime died mid-delivery. The next process delivers again (`again: true`): the push
 * and the "find, then create or edit" are safe to repeat (docs/delivery.md).
 */
export interface DeliverStartedPayload extends DeliverAt, DeliverRemote {
  /** The task's branch, from `workspace.prepared`. */
  branch: string;
  /** The pull request's target branch; it is never pushed. */
  base: string;
  /** This delivery repeats one the log holds without an end. */
  again?: true;
  /**
   * The identity the `gh` commands of this delivery act as (`x-ofs.deliver.as`), when it is not
   * the reserved `default`. The name only: never a token, a key, a key's path or a JWT.
   */
  identity?: string;
}

/** The task's branch was pushed, and only that branch. */
export interface DeliverPushedPayload extends DeliverAt, DeliverRemote {
  branch: string;
  /** The commit the branch pointed at: what the remote now holds. */
  commit: string;
}

/** A pull request the runtime opened, or the one it found and updated. */
export interface DeliverPullRequestPayload extends DeliverAt {
  action: "opened" | "updated";
  url: string;
  number: number;
  /** The target branch. */
  base: string;
  /** The task's branch. */
  head: string;
  /** The commit the head branch was pushed at. */
  commit: string;
  /** Whether it is a draft now. An update never changes this, except `readied` below. */
  draft: boolean;
  /**
   * This delivery took the pull request out of draft (`x-ofs.deliver.ready` with an approving
   * review in the task's log; docs/delivery.md). Absent when it did not.
   */
  readied?: true;
  /** The identity `gh` acted as, when it is not the reserved `default`. The name only. */
  identity?: string;
}

/** The delivery did not finish; the stage's attempt fails with this reason. */
interface DeliverFailedPayload extends DeliverAt {
  cause: DeliverCause;
  /** One sentence for a person: what went wrong and what to do. Never a credential. */
  reason: string;
}

/**
 * The base of the pull request holds every commit of the task's branch, so there was nothing to
 * deliver: nothing was pushed and no pull request was asked for. The stage ends with this in its
 * outputs and is not asked again (docs/delivery.md, "Nothing to deliver").
 */
export interface DeliverNothingPayload extends DeliverAt {
  /** The task's branch, and the commit it is at. */
  branch: string;
  head: string;
  /** The target branch, and a commit of it that holds what the task's branch holds. */
  base: string;
  commit: string;
}

/** The payloads of the events of this module, by type (part of `PayloadMap`). */
export interface DeliverPayloadMap extends SyncPayloadMap {
  "deliver.started": DeliverStartedPayload;
  "deliver.pushed": DeliverPushedPayload;
  "deliver.pull_request": DeliverPullRequestPayload;
  "deliver.failed": DeliverFailedPayload;
  "deliver.nothing": DeliverNothingPayload;
}

/**
 * That a task's last delivery had nothing to deliver (`deliver.nothing`), and that the task never
 * delivered a pull request. The readers of a task carry it where they would carry `TaskDelivery`.
 */
export interface NothingDelivered {
  /** The target branch, and the commit of it that holds what the task's branch holds. */
  base: string;
  commit: string;
  /** ISO time of that event. */
  at: string;
}

/**
 * The pull request a task delivered, read from its log (the last `deliver.pull_request`). What
 * `ofs show`, `ofs tasks --json`, the MCP task record and the control room's API carry.
 */
export interface TaskDelivery {
  url: string;
  number: number;
  base: string;
  head: string;
  commit: string;
  draft: boolean;
  /** Whether the last delivery opened the pull request or updated it. */
  action: "opened" | "updated";
  /** ISO time of that event. */
  at: string;
}
