/**
 * What `GET /api/task/<id>/pull-requests` says (`pull-requests.ts`): the pull requests the task's
 * own log names, each as the forge had it when it was last read. Types only, so the control room's
 * page can name them without the server's code.
 */

/**
 * How a check stands. `expected` is one the target branch requires that has not reported yet.
 * `stopped` is one that ended without a verdict (cancelled, stale, or a result this version does
 * not know): it is never counted as passed.
 */
export type PullCheckState =
  | "failed"
  | "stopped"
  | "running"
  | "queued"
  | "expected"
  | "passed"
  | "skipped";

export interface PullCheckView {
  name: string;
  state: PullCheckState;
  /** Whether the target branch takes no merge without it. */
  required: boolean;
  /** The step it is at or failed at, what it said of itself, or the workflow it is a job of. */
  detail?: string;
  /** Who ran it: `GitHub Actions`. Absent for a status an outside service set. */
  by?: string;
  startedAt?: string;
  endedAt?: string;
  /** An `https:` address of it, when the forge gives one. */
  url?: string;
}

export type PullState = "draft" | "open" | "merged" | "closed";

/** One file a pull request changes, with the lines the forge counts as added and removed. */
export interface PullFileView {
  path: string;
  added: number;
  removed: number;
  /** What became of it; absent where the forge did not say. */
  change?: "changed" | "added" | "removed" | "renamed";
}

/** What a pull request changes against its target, as the forge counts it. */
export interface PullChangesView {
  files: number;
  added: number;
  removed: number;
  /** The files, in the forge's order: at most 100, so fewer than `files` for a larger change. */
  list: PullFileView[];
}

export interface PullReadingView {
  /** When the forge was asked, by the server's clock. */
  readAt: string;
  title: string;
  /** Markdown, as it was written; empty when there is none. */
  body: string;
  state: PullState;
  /** The commit the checks below belong to. */
  commit: string;
  /**
   * `behind`: the task pushed `pushed` after this commit, so the forge's answer is of an older one
   * and its checks are left out. `other`: this commit is none the task's log names, so somebody
   * else pushed it. `current` otherwise.
   */
  standing: "current" | "behind" | "other";
  /** The newest commit the task pushed, where the forge's is another. */
  pushed?: string;
  /** Required ones first, and of those a failed one; each check once, by its newest attempt. */
  checks: PullCheckView[];
  /** How many more the commit has than one answer of the forge holds; they were not read. */
  unread: number;
  /** The files it changes and their lines; absent when the forge did not say. */
  changes?: PullChangesView;
}

/** Why the forge could not be read. The words are the page's. */
export type PullReadFailure =
  | "no-gh"
  | "signed-out"
  | "rate-limited"
  | "not-readable"
  | "offline"
  | "timeout"
  | "no-address"
  | "config"
  | "unexpected";

export interface TaskPullRequestView {
  url: string;
  number: number;
  /**
   * The last reading that worked, however long ago: `readAt` says when. Absent when none has since
   * the server started; without `failed` too, the forge has not answered yet.
   */
  reading?: PullReadingView;
  /** The newest read failed: `reading`, when there is one, is older than that. */
  failed?: { reason: PullReadFailure; at: string };
  /** The task's own log says that its change landed, whatever the forge calls the pull request. */
  landed?: { commit?: string };
}

export interface TaskPullRequestsResponse {
  /** The server's time, which the times above are measured against. */
  now: string;
  /** The one the task worked on last is last. */
  pulls: TaskPullRequestView[];
  /**
   * When to ask again, in ms: in a moment while the forge is being asked, for no answer waits for
   * it. Absent when nothing of it can change any more.
   */
  againMs?: number;
}
