/**
 * The answers of the visit routes (`visit.ts`): one visit of one stage of a task in depth, and its
 * events. A visit is named by `n`, its place among the task's `stage.started` events counted from
 * 1 (`course-types.ts`). Its events are those from its `stage.started` up to the next
 * `stage.started` of the task, so every event after the first stage began is of exactly one visit.
 */
import type { PolicyOwner } from "../../../model/permission-record.js";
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
  kind: VisitEventKind;
  /** For a `permission.decided`: the call it is of, as the activity names it. */
  call?: { turn: number; n: number };
}

/** One tool call of a turn: as its runner last recorded it, or as it was stored with the turn. */
export interface TurnCallView {
  /** The sequence number of the turn's `turn.started`: it names the turn. */
  turn: number;
  /** Its place among the calls of the turn, from 1. The same while the turn runs and after. */
  n: number;
  /** The call's kind for the agent protocol: `read`, `edit`, `execute` and the like. */
  kind: string;
  title: string;
  /** Only where it says more than `title`. */
  command?: string;
  /** What the permission policy answered, when the agent asked. */
  decision?: "allowed" | "denied";
  /** Why it was denied, where the turn's record says. */
  reason?: string;
  /** Whose rule or default denied it: the runtime's own, the machine's `config.yaml` or the factory's `factory.yaml`. */
  from?: PolicyOwner;
  /** What it wrote last, while it runs, when its agent says so. */
  output?: string;
  status?: string;
  /** When the policy decided, else when the call began. */
  at?: string;
  endedAt?: string;
  /** The id of its `permission.decided`, once the turn has ended. */
  event?: string;
}

/** One agent turn, from its two events. */
export interface TurnView {
  /** The sequence number of its `turn.started`. */
  seq: number;
  /** Its place among the turns that are listed, from 1. */
  n: number;
  /** The ids of its `turn.started` and its `turn.completed`. */
  events: string[];
  kind: string;
  attempt: number;
  stage?: string;
  startedAt: string;
  endedAt?: string;
  /** A runner is running it now. */
  running: boolean;
  calls: number;
}

/** A row of the activity: a turn, a call of one, several calls of one, or any other event. */
export type ActivityUnit =
  | { event: EventView & { kind: VisitEventKind } }
  | { turn: TurnView }
  | { call: TurnCallView }
  /** Calls `from` up to `to` of `of` calls, which `/calls/<turn>` gives. */
  | {
      calls: { turn: number; n: number; from: number; to: number; of: number };
    };

/** What is counted of the rows that are not given: how many, and of what. */
export interface ActivityMiddle {
  count: number;
  calls: number;
  turns: number;
  commits: number;
  failedChecks: number;
  deniedCalls: number;
  /** Its rows, when they were asked for (`middle=1`): the calls of a turn as one row. */
  units?: ActivityUnit[];
}

/**
 * `GET /api/task/<id>/visit/<n>/activity?kind=&middle=`: what happened in a visit, or with `all`
 * for `<n>` in the task: how it began and what is newest. What lies between is counted, and given
 * with `middle=1`. The calls of a turn are there while it runs, from the runner's record of it,
 * and are the same rows once it has ended.
 */
export interface VisitActivityResponse {
  /** How many rows there are of each kind: the calls of a turn are `permissions`. */
  counts: Record<VisitEventKind, number>;
  /** How many rows there are of the kinds asked for. */
  total: number;
  /** A turn is running now. */
  live: boolean;
  start: ActivityUnit[];
  /** Absent where so little lies between that `start` and `end` hold it. */
  middle?: ActivityMiddle;
  /** The last turn, where it is in the middle and what follows is of it or after it. */
  current?: TurnView;
  end: ActivityUnit[];
}

/** `GET /api/task/<id>/visit/<n>/calls/<turn>?from=&to=`: calls of one turn, by their places. */
export interface TurnCallsResponse {
  calls: TurnCallView[];
  /** How many calls the turn has made. */
  of: number;
}
