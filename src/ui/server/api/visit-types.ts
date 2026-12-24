/**
 * The answers of the visit routes (`visit.ts`): one visit of one stage of a task in depth, and its
 * events. A visit is named by `n`, its place among the task's `stage.started` events counted from
 * 1 (`course-types.ts`). Its events are those from its `stage.started` up to the next
 * `stage.started` of the task, so every event after the first stage began is of exactly one visit.
 */
import type { EventView } from "../api-types.js";

/** One run of a check in the visit. */
export interface VisitCheckRunView {
  attempt: number;
  at: string;
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
  durationMs?: number;
  /** The `check.ran` event, whose `payload.output` is the run's output. */
  event: string;
}

export interface VisitCheckView {
  name: string;
  command: string;
  /** The result of its last run. */
  passed: boolean;
  runs: VisitCheckRunView[];
}

/** One tool call a permission was decided for. */
export interface VisitPermissionView {
  at: string;
  tool: string;
  toolKind?: string;
  command?: string;
  decision: "allowed" | "denied";
  /** Why; absent in a log written before it was recorded. */
  reason?: string;
  event: string;
}

export interface VisitCommitView {
  at: string;
  repository: string;
  commit: string;
  /** At most 50 of the files it changed, and how many there were. */
  paths: string[];
  pathCount: number;
  event: string;
}

/** One agent turn of the visit, the stage's own or one for an edge or a gate. */
export interface VisitTurnView {
  kind: string;
  attempt: number;
  startedAt?: string;
  endedAt?: string;
  toolCalls?: number;
  inputTokens?: number;
  outputTokens?: number;
  /** What the adapter reported, else what the runtime estimated; absent when neither. */
  usd?: number;
  durationMs?: number;
  stopReason?: string;
  /** The `turn.completed` event, whose `payload.prompt` and `payload.reply` are the texts. */
  event?: string;
}

/** The kinds the events of a visit are counted and asked for by. */
export type VisitEventKind =
  | "turns"
  | "checks"
  | "permissions"
  | "commits"
  | "gates"
  | "errors"
  | "runtime"
  | "other";

/** `GET /api/task/<id>/visit/<n>`. */
export interface TaskVisitResponse {
  n: number;
  /** How many visits the task has. */
  of: number;
  stage: string;
  visit: number;
  /** The most visits the stage may have, as its `visit.counted` says; absent when none says. */
  maxVisits?: number;
  startedAt: string;
  endedAt?: string;
  worker?: string;
  adapter?: string;
  model?: string;
  /** The commit the visit began on and the one it ended on. */
  baseCommit?: string;
  headCommit?: string;
  checks: VisitCheckView[];
  /** How many requests were allowed and denied, and the denied ones with the first allowed. */
  allowed: number;
  denied: number;
  permissions: VisitPermissionView[];
  commits: VisitCommitView[];
  turns: VisitTurnView[];
  /**
   * The review that looked at this visit's work: the next visit of a review stage after it, with
   * the reviewer the policy chose and why the risk tier is what it is.
   */
  reviewedBy?: {
    n: number;
    stage: string;
    adapter?: string;
    model?: string;
    role?: string;
    independence?: string;
    tier?: string;
    tierReasons: string[];
    skipped?: string;
  };
  /** The events of the visit by kind, and all of them. */
  counts: Record<VisitEventKind, number>;
  total: number;
}

/**
 * `GET /api/task/<id>/visit/<n>/events?after=&limit=&kind=`: a page of the visit's events in log
 * order, as `/api/task/<id>/events` gives them. `kind` is one or more kinds with commas between;
 * without it every kind but `runtime` is given.
 */
export interface VisitEventsResponse {
  events: (EventView & { kind: VisitEventKind })[];
  /** Pass as `after` for the next page. */
  next: number;
  done: boolean;
}

/** `GET /api/task/<id>/visit/of/<event>`: the visit an event is of; `n` is null before the first. */
export interface VisitOfEventResponse {
  n: number | null;
  seq: number;
}
