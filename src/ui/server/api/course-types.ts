/**
 * The answer of `GET /api/task/<id>/course` (`course.ts`): what the visits of a task's stages did
 * that the header of the task does not say, folded from the few event types that say it. A delivery
 * with its steps and its pull request, a review with its findings, a command with its runs and
 * what it waits for. The page of a task draws each as the body of that visit.
 *
 * A visit is named by `n`: its place among the task's `stage.started` events, counted from 1, which
 * is its place in `stageVisits` of the task's answer too. A stage's own count of visits starts
 * again when its scope is entered again, so the stage and that count do not name one visit.
 */

/** One look at the target branch before a push (`deliver.synced`). */
export interface CourseSyncView {
  at: string;
  outcome: "current" | "merged" | "conflict" | "refused" | "blocked" | "failed";
  base?: string;
  /** The commit before the sync, the target's head as fetched, and the merge commit made. */
  head?: string;
  target?: string;
  merged?: string;
  /** The files git could not merge (at most 50), and how many there were. */
  conflicts: string[];
  conflictCount: number;
  /** Files both sides changed that git merged without a conflict: how many. */
  overlapCount: number;
  reason?: string;
  durationMs?: number;
}

export interface CoursePullRequestView {
  at: string;
  action: "opened" | "updated";
  url: string;
  number: number;
  base: string;
  head: string;
  commit?: string;
  draft: boolean;
}

/** What a delivering stage did in one visit (docs/delivery.md). */
export interface CourseDeliveryView {
  repository?: string;
  branch?: string;
  base?: string;
  syncs: CourseSyncView[];
  /** The branch reached the remote: when, and the commit the remote then held. */
  pushed?: { at: string; branch: string; commit: string };
  pullRequest?: CoursePullRequestView;
  /** The delivery could not be finished: the cause's name and one sentence for a person. */
  failed?: { at: string; cause: string; reason: string };
  /** The pull requests of the stack this one is in, bottom to top. */
  stack?: string[];
  /** What it published on the pull request, and what it did not. */
  artifacts: {
    name: string;
    kind: string;
    published: boolean;
    reason?: string;
  }[];
}

export interface CourseFindingView {
  file: string;
  line: number;
  severity: string;
  description: string;
  /** What it blocked as; `none` for a note; absent in a review that does not say. */
  blocks?: string;
  /** What kind of problem it is; absent in an older review and where a note was given none. */
  category?: string;
}

/** What a review stage did in one visit (docs/review.md). */
export interface CourseReviewView {
  /** Which review of the task by this stage it is, counted from 1; a skipped one counts. */
  round: number;
  tier?: string;
  /** Why the tier is what it is, one line per rule. */
  tierReasons: string[];
  reviewer?: {
    role?: string;
    adapter: string;
    model: string;
    independence?: string;
    escalated?: boolean;
  };
  /** The policy skipped the review for low risk: its reason. */
  skipped?: string;
  /** Absent while no output of the visit was accepted. */
  verdict?: "approved" | "changes_requested";
  /** The runtime derived another verdict than the reviewer wrote. */
  corrected?: boolean;
  /** `places` and `shown` as in `CriterionReviewView` (`evidence-types.ts`). */
  criteria: {
    id: string;
    met: boolean;
    evidence: string;
    places?: { file: string; line: number }[];
    shown?: false;
  }[];
  findings: CourseFindingView[];
  /** The review as it was posted on the pull request. */
  posted?: { url: string; event: string; comments: number; inBody: number };
  postFailed?: { cause: string; reason: string };
}

export interface CourseCommandRunView {
  run: number;
  startedAt: string;
  endedAt?: string;
  exitCode?: number | null;
  /** `success`, `fail`, `retry`, `unlisted`, `timeout`, `not-started`, `bad-outputs`. */
  result?: string;
  timedOut?: boolean;
  durationMs?: number;
  reason?: string;
  /** The `command.ended` event, whose `payload.output` is the run's output. */
  event?: string;
}

/** What a command stage did in one visit (docs/execution.md, `x-ofs.run`). */
export interface CourseCommandView {
  command: string;
  runs: CourseCommandRunView[];
  /** What the command wrote as its outputs, each that is one value, in its order (`{"passed": 214}`). */
  results?: { name: string; value: string }[];
  /** A commit was made in the visit: of what the command left in the worktrees, or by the command. */
  committed: boolean;
  /** The last run asked to be run again: the visit waits. Absent once a later run began. */
  wait?: {
    at: string;
    intervalSeconds: number;
    dueAt: string;
    firstStartedAt: string;
    maxRuns?: number;
    timeoutSeconds?: number;
    /** What the command says it waits for ("landing: in the merge queue"). */
    note?: string;
  };
}

export interface CourseVisitView {
  n: number;
  stage: string;
  visit: number;
  /** The sequence number of its `stage.started`. */
  seq: number;
  startedAt: string;
  /** The commit the work was at when it began; absent where the log does not say. */
  startCommit?: string;
  delivery?: CourseDeliveryView;
  review?: CourseReviewView;
  command?: CourseCommandView;
}

export interface TaskCourseResponse {
  /** Every visit of the task, in the order it entered them. */
  visits: CourseVisitView[];
}
