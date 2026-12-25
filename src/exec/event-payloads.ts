/**
 * The pieces the event payloads of `events.ts` are built from: a text kept by digest, the values
 * a few payloads share, and the small unions a reader matches on. `events.ts` re-exports every
 * name here, so an importer of the event log sees one module.
 *
 * They live apart from `PayloadMap` only so that neither file grows past what one screenful of
 * `docs/events.md` describes; nothing here knows about a task, a store or a step.
 */
import type { Json, TurnUsage } from "../model/types.js";
import type { Actor } from "./actor.js";

/**
 * A piece of text kept by digest. Short texts are inline in `text`. Longer ones (and every check
 * output) are written to `factories/<id>/blobs/<sha256>`; `blob` is that path relative to the
 * factory folder and `excerpt` holds the head and tail.
 */
export interface TextRef {
  sha256: string;
  /** Size in bytes (UTF-8). */
  size: number;
  text?: string;
  blob?: string;
  excerpt?: { head: string; tail: string };
}

/** `check.ran`: one run of a check command of a stage. */
export interface CheckRanPayload {
  /** The commit a delivering stage's check began on; absent when something was uncommitted. */
  checkedCommit?: string;
  visit: number;
  attempt: number;
  name: string;
  command: string;
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  output: TextRef;
  /**
   * Nothing was run: the `check.ran` of this id passed on this very commit, and the delivery after
   * it failed. The other fields are that run's, with no time of its own (docs/delivery.md).
   */
  passedBefore?: string;
  /** Where it ran (`src/model/place.ts`); absent in a log written before it was recorded: `local`. */
  place?: string;
}

/** `output.accepted`: the outputs a stage's visit ended with. */
export interface OutputAcceptedPayload {
  visit: number;
  attempt: number;
  outputs: Json;
  /**
   * The stage declares `x-ofs.decisions`: `outputs.decisions` is the list the runtime gave ids
   * to (`src/exec/decisions.ts`). Absent for any other stage, whatever its outputs are called.
   */
  decisions?: true;
}

/** One acceptance criterion of a task (`src/exec/criteria.ts`). */
export interface TaskCriterion {
  /**
   * `AC1`, `AC2`, ...: the number after the highest the task's log has used, so an id names one
   * criterion for the whole task and is never given to another. A log written before ids were
   * kept restarts at `AC1` with each replacement.
   */
  id: string;
  text: string;
}

/**
 * One change an answer at a gate made to a task's criteria (`criteriaOps` of `gate.answered`).
 * The answer's `criteria` is what is in force; the ops say how it came from the list before, and
 * a reader that finds the two in disagreement goes by `criteria`. Absent in a log written before
 * ids were kept.
 */
export type CriterionOp =
  | { op: "add"; id: string; text: string }
  | { op: "remove"; id: string }
  | { op: "change"; id: string; text: string };

/** The part of `task.created` that carries the request's acceptance criteria and the trigger that started it. */
export interface TaskCriteriaPayload {
  /**
   * The acceptance criteria given with the request (`ofs run --criteria`, `start_task`'s
   * `criteria`). Absent for a task that was given none, and in every log written before the
   * version that records them.
   */
  criteria?: TaskCriterion[];
  /**
   * The automation that started the task (docs/execution.md, "Poll triggers" and "Schedules that
   * start a task"). Absent for a task a person or an agent started from a request of their own.
   */
  trigger?: TaskTrigger;
}

/** Where a task an automation started came from. */
export interface TaskTrigger {
  automation: string;
  /**
   * The key of the item its poll listed; with `by`, the time of the schedule the task was started
   * for, or the time somebody asked, ISO 8601.
   */
  key: string;
  /**
   * What started the one task of an automation without a poll: a time of its schedule, or somebody
   * who asked for it now, who is the event's `actor`. Absent for a task of a poll's item.
   */
  by?: "schedule" | "asked" | undefined;
  /** Who claimed the item in its source before the task was created; absent: nothing was claimed. */
  claimant?: string | undefined;
  /**
   * The claim was taken over: who held the item before, and when that claim had run out, as the
   * source said both. Absent for an item nobody held.
   */
  after?: { by: string; expired?: string } | undefined;
  /**
   * The task goes first, for a run slot and in the work pool: the automation's file said so
   * (`x-ofs.poll.urgent`) when the task was created. Absent for a task that waits its turn.
   */
  urgent?: true | undefined;
  /** The loop the automation said it was (`x-ofs.loop`); absent for an automation that is none. */
  loop?: string | undefined;
  /**
   * The events of other tasks a `watch` started the task for (docs/improve.md, "Loops that start tasks"). They
   * start no second task of the automation. The request then holds text of those tasks' logs,
   * each line marked, and none of it may go into the pull request (`log-evidence.ts`).
   */
  evidence?: string[] | undefined;
}

export interface EdgeOption {
  to: string;
  when?: string;
}

/**
 * How an edge was chosen, as `edge.chosen` records it: `code` (the only edge), `model` (the scope
 * worker, with the number it picked), `output` (a condition on a stage's output or on a gate's
 * answer), or `limit` (the runtime took the forward edge of a stage that reached its visit limit,
 * after the `visit-limit` gate was answered `accept`).
 */
export interface EdgeChoice {
  how: "code" | "model" | "output" | "limit";
  /** `how: model`: the number the scope worker picked (1-based). */
  choice?: number;
  /** The reason the scope worker gave, when it gave one. */
  reason?: string;
  /** `how: output`: the condition that held, absent for the edge that carries none. */
  condition?: EdgeConditionPayload;
  /**
   * The stage the chosen edge names, when the runtime entered another in its place: the stage
   * that makes the task's proof plan, after an answer changed the criteria (docs/proof.md). `to`
   * is the stage that was entered.
   */
  insteadOf?: string;
}

/**
 * How a gate opened: asked for by its stage mid-work, opened when the stage's work was done, or
 * opened by the runtime itself at a stage's visit limit (`limit`, docs/execution.md) — the one
 * mode no factory declares.
 */
export type GateMode = "requested" | "completion" | "limit";

/**
 * The condition that chose an edge (`how: "output"`): the output key or the gate it read, the
 * stage it was read from, and the value seen. A value whose JSON text is longer than
 * `MAX_LOGGED_VALUE` characters is logged by digest and length instead.
 */
export interface EdgeConditionPayload {
  /** The output key read; absent when the condition read a gate's answer. */
  output?: string;
  /** The gate whose last answer was read; absent when the condition read an output. */
  gate?: string;
  /** The stage the output, or the gate, belongs to. */
  of: string;
  value?: Json;
  /** sha256 of the value's JSON text, for a value too long to log. */
  digest?: string;
  /** Length of that JSON text in characters. */
  length?: number;
  /** Set when the condition also asked for unchanged work: the earlier visit it is the same as. */
  workUnchanged?: SameWork;
}

/** An earlier visit of a stage that ended at the commit the last one ended at. */
export interface SameWork {
  visit: number;
  /** The head commit of the task's branch at the end of both visits. */
  commit: string;
}

/** Longest value an `edge.chosen` event holds as it is; a longer one goes in by digest. */
export const MAX_LOGGED_VALUE = 200;

/**
 * What an agent reported about a turn's cost, and what the runtime estimated when it reported
 * none. One shape for the event log, the transcript and the driver: see `TurnUsage`.
 */
export type Usage = TurnUsage;

/**
 * A turn the runtime cut (docs/harness.md): which limit cut it, that limit in seconds, and the
 * last thing the agent sent before it. A reader can tell a stalled turn from one that hit the
 * hard limit on wall time without reading the message.
 */
export interface TurnCutPayload {
  limit: "stall" | "max";
  limitSeconds: number;
  /** ISO time of the last activity; the turn's start when the agent sent nothing at all. */
  lastActivityAt: string;
  /** What it was, without its content (`tool call "npm test" (execute)`, `message text`, ...). */
  lastActivity?: string;
  /** The stage visit whose turn was cut; absent for a turn that belongs to no stage. */
  stage?: string;
  visit?: number;
}

/** What a score is about: one worker's turns, one stage, or the whole task. */
export interface ScoreTarget {
  kind: "worker" | "stage" | "task";
  /** The worker id or stage name; absent for `task`. */
  name?: string;
}

/** One code check of a benchmark task (`x-ofs.checks` on the task), run after the trial. */
export interface BenchCheckPayload {
  name: string;
  command: string;
  passed: boolean;
  exitCode: number | null;
  timedOut: boolean;
  durationMs: number;
  output: TextRef;
}

/** One git worktree of a task, as the runtime prepared it. */
export interface PreparedRepo {
  /** `owner/name` (with the forge when declared) of the repository. */
  repository: string;
  /** Folder of the worktree, relative to the task's workspace folder. */
  dir: string;
  branch: string;
  baseCommit: string;
}

export interface WorkspacePreparedPayload {
  /** The base of a workspace that is one git work tree; null for a plain folder or several repositories. */
  baseCommit: string | null;
  /** The task's git worktrees (empty for a plain folder or a provider that keeps no manifest). */
  repos: PreparedRepo[];
  /**
   * The folder of `repos` that the task's checks run in, when the workspace is that one worktree:
   * its setup and finally steps start there. Absent, they start in the task's workspace folder: with
   * no repository or several, in a benchmark trial, and in the log of a version whose steps always
   * did.
   */
  stepsIn?: string;
  /**
   * `prepare`: logged when the workspace was first prepared. `stage.started`: a task started by
   * an older version, whose base is taken from its first `stage.started` (decision 237).
   */
  from: "prepare" | "stage.started";
}

/**
 * The work of a failed or cancelled task is done: a person finished it **by hand** (`ofs resolve`,
 * decision 335), or the runtime found it in its target branch (`actor.kind` is `runtime`,
 * 699). Why it counts as done, and the commit the work is in when one is named. The
 * task's status does not change, and a later `task.retried` ends the resolution
 * (`resolution.ts`).
 */
export interface TaskResolvedPayload extends DelegatedFields {
  note: string;
  /** Full commit id: the one a person named, or the target's when the runtime found the work. */
  commit?: string;
  /** The repository the commit was found in, as `workspace.prepared` names it. */
  repo?: string;
  by: string;
  channel: string;
  /** Whether the command ran in an interactive terminal (absent when not known). */
  interactive?: boolean;
  /** Who resolved it (`actor.ts`); absent in a log written before it was recorded. */
  actor?: Actor;
}

/**
 * What was done to a task from outside the factory: its work taken to another branch, commits
 * pushed to its branch, its pull request merged or queued, a check run again on the forge, the
 * machine's config changed while it was open, its worktree edited between turns, or anything
 * else in words.
 */
export const INTERVENTION_KINDS = [
  "take",
  "push",
  "merge",
  "rerun",
  "config",
  "worktree",
  "note",
] as const;

export type InterventionKind = (typeof INTERVENTION_KINDS)[number];

/** The work a `take` names: the task's commit, and the branch it was taken to. */
export interface TakenWork {
  /** Full commit id. */
  commit: string;
  /** The repository the commit was found in, as `workspace.prepared` names it. */
  repo: string;
  branch: string;
}

/**
 * What the runtime saw of a push or a merge it noticed by itself (docs/delivery.md, "What the
 * runtime notices"). The names in it are what the commit and the forge say, never who acted.
 */
export interface NoticedAct {
  /** The task's branch in its `worktree` or on the `remote`, or the step that read the pull request. */
  in: "worktree" | "remote" | "delivery" | "landing";
  /** Full id of the newest commit of a push, or of the merge as the forge gives it. */
  commit?: string;
  /** How many commits a push holds, a merge of another branch counted as one. */
  commits?: number;
  /** The first line of the newest commit of a push. */
  title?: string;
  /** The author field of that commit. */
  author?: string;
  /** The login the forge gives as the one that merged. */
  mergedBy?: string;
}

/** Who made an intervention, as the other events a person makes record it. */
export interface IntervenedBy {
  /**
   * `human`, `delegate`, `agent` for an agent that names no delegate, or `runtime` for an act the
   * runtime noticed: it says who made the record, and nobody is named as the one who acted.
   */
  by: string;
  /** The delegate's declared name, when `by` is `delegate`. */
  delegate?: string;
  channel: string;
  /** Whether the command ran in an interactive terminal (absent when not known). */
  interactive?: boolean;
  actor?: Actor;
}

/**
 * Something was done to the task from outside the factory: told with `ofs note`, or
 * `noticed` by the runtime. A record only: no state of the task comes from it. `text` is what was
 * done and why.
 */
export type TaskIntervenedPayload = IntervenedBy &
  (
    | ({ kind: "take"; text?: string } & TakenWork)
    | {
        kind: Exclude<InterventionKind, "take">;
        text: string;
        /** Set on an act the runtime noticed by itself; absent on one that was told. */
        noticed?: NoticedAct;
      }
  );

/**
 * How a command stage's command ended: the result its exit code maps to, a code the stage does
 * not list, the timeout, a shell that could not be started, or outputs that are not outputs.
 * `retry` is a code the stage asks to be run again on (`x-ofs.run.retry`).
 */
export type CommandOutcome =
  | "success"
  | "fail"
  | "retry"
  | "unlisted"
  | "timeout"
  | "not-started"
  | "bad-outputs";

/** How one `x-ofs.finally` step ended. There is no `retry`: a step runs once per end. */
export type FinallyOutcome = "success" | "fail" | "timeout" | "not-started";

/**
 * One rule of the machine config's `delegates` as it was declared (`src/registry/delegates.ts`):
 * the record of why a delegate's answer, or its note on a gate, was allowed. The executor never
 * reads it.
 */
export interface DelegateRulePayload {
  factory: string;
  gate: string;
  stage?: string;
  answers?: string[];
}

/**
 * What `task.retried`, `task.cancelled`, `task.resolved` and `message.sent` carry beside `by` when
 * a delegate gave the command (`--as`, docs/cli.md): all three, or none for anyone else.
 */
export interface DelegatedFields {
  /** The delegate's declared name. */
  delegate?: string;
  /** The person it acted for: the one named by the machine config that declares the delegate. */
  for?: string;
  /** The entry of its `commands` that allowed it, as declared. */
  rule?: { factory: string; commands: string[] };
}

export type RiskTier = "low" | "medium" | "high";
export type ReviewIndependence =
  | "different-family"
  | "different-model"
  | "same-model-new-session";

/**
 * Why a reviewer was chosen among several: it reviewed the task before (`own`); of the equally
 * independent ones its last review is longest ago (`turn`); no other is as independent.
 */
export type ReviewerReason = "own" | "turn" | "most-independent";

/**
 * Where the time of a turn went, in `turn.completed`. Every field is absent in a log written
 * before the runtime recorded them, and a reader must take that as "not recorded", never as zero.
 */
export interface TurnTimesPayload {
  /** How long the driver's turn took, from the request to its result, as a check's `durationMs`. */
  durationMs?: number;
  /**
   * Wall time covered by at least one tool call of the turn: overlapping calls are counted once.
   * Absent when the driver gave no times for the turn's calls (`src/exec/turn-times.ts`).
   */
  toolMs?: number;
  /** How many of the turn's `toolCalls` have a start and an end, and so are in `toolMs`. */
  toolCallsTimed?: number;
}

/** Whether a judge was given the change and a copy of the code: at which commits, or why not. */
export type ScoredCode =
  | { given: true; commits: string[] }
  | { given: false; reason: string };
