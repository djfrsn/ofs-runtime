/**
 * One task's full record: its summary (`records.ts`) with its position, its gates, its accepted
 * outputs, its workspace and worktrees, its documents, the `x-ofs.finally` steps that did not
 * succeed, what its agent turns cost and the reasoning effort each ran at. What `ofs show`, the MCP tool `get_task` and the
 * control room's task page are built from.
 */
import { taskNothing } from "../deliver/state.js";
import type { NothingDelivered } from "../deliver/types.js";
import {
  documentsLeftOut,
  storedDocuments,
  type DocumentLeftOut,
  type DocumentVersion,
} from "../documents/log.js";
import { noteActor } from "../exec/actor.js";
import {
  approvalText,
  CRITERIA_EVENTS,
  criteriaHistory,
  criteriaInForce,
  criteriaProposal,
  gateAnswerActor,
  type CriteriaChange,
  type CriteriaProposal,
  type CriterionHistory,
} from "../exec/answerer.js";
import { checkRunPlaces, type CheckRunPlace } from "../exec/check-runs.js";
import type { TaskDecision } from "../exec/decisions.js";
import type { TaskCriterion } from "../exec/events.js";
import { FINALLY_LOG_TYPES, lastEnd } from "../exec/finally-log.js";
import { taskFindings, type TaskFindings } from "../exec/findings.js";
import { taskWorkspacePath } from "../exec/home.js";
import { gateNoteView } from "../exec/gate-note.js";
import type { DelegatedCommand } from "../exec/delegated.js";
import {
  delegatedCommands,
  taskInterventions,
  type Intervention,
} from "../exec/intervened.js";
import { messageThread } from "../exec/message-ahead.js";
import type { ThreadEntry } from "../exec/message-log.js";
import { phaseStage, type Frame, type Phase } from "../exec/position.js";
import { type QaCheck, taskQa } from "../exec/qa.js";
import { startedByQueue, type StartedByQueue } from "../exec/queue-log.js";
import { taskRefusals, type TaskRefusals } from "../exec/refusals.js";
import { gateApproval, taskRunTo, type RunTo } from "../exec/run-to.js";
import { taskRounds, type TaskRound, workEvents } from "../exec/rounds.js";
import {
  TERMINAL_STATUSES,
  type Store,
  type TaskRecord,
} from "../exec/store.js";
import {
  sumTurnCosts,
  turnEfforts,
  type TurnCostTotals,
  type TurnEffort,
} from "../exec/turn-cost.js";
import { agentTimeOf, type AgentTime } from "../model/agent-time.js";
import type { Json } from "../model/types.js";
import type { RegisteredFactory } from "../registry/config.js";
import {
  loggedWorktrees,
  taskWorktrees,
  type TaskWorktree,
} from "../registry/task-worktrees.js";
import {
  gateSummary,
  locateTask,
  taskSummary,
  type GateSummary,
  type TaskSummary,
} from "./records.js";

/** One run of an `x-ofs.finally` step, as `ofs show` and the control room report it. */
interface FinallyStepSummary {
  name: string;
  /** The end the run belongs to. */
  end: string;
  result:
    | "success"
    | "fail"
    | "timeout"
    | "not-started"
    | "started"
    | "not-run";
  exitCode?: number | null;
  /** Why it did not succeed; absent for a step that succeeded. */
  reason?: string;
}

interface TaskPosition {
  /** Scope names from the root down. */
  scopes: string[];
  /** Step machine phase: edges, enter, turn, checks, gates, wait, done. */
  phase: Phase["kind"];
  /** The stage the phase concerns, when there is one. */
  stage?: string;
}

export interface TaskDetail extends TaskSummary, StartedByQueue {
  position: TaskPosition;
  openGates: GateSummary[];
  gates: GateSummary[];
  /** Latest accepted outputs per stage. */
  outputs: Record<string, { visit: number; outputs: Json }>;
  visits: Record<string, number>;
  /**
   * How far the task runs (`ofs answer --to`, docs/execution.md): the target, the answer that
   * said so, the gates it answered on the way and whether the task is stopped there. Absent when
   * no answer says, and for a completed or cancelled task.
   */
  runTo?: RunTo;
  /** The rounds of a task that was opened again (`ofs reopen`), the first one first; absent for any other. */
  rounds?: TaskRound[];
  result?: Json;
  /**
   * That the task's last delivery had nothing to deliver, and the commit of the base that holds
   * the work (docs/delivery.md). Absent for a task that delivered a pull request.
   */
  nothingDelivered?: NothingDelivered;
  /**
   * The acceptance criteria in force: those given with the request (`ofs run --criteria`), or
   * those of the last answer that replaced them (`ofs answer --criteria`). Absent without any.
   */
  criteria?: TaskCriterion[];
  /** The answer `criteria` come from; absent while no answer replaced them. */
  criteriaChange?: CriteriaChange;
  /**
   * Every criterion the task has had, removed ones too, with when, at which gate and by whom
   * each was proposed, approved, added, changed or removed. Absent while no answer changed the
   * criteria and none were proposed.
   */
  criteriaHistory?: CriterionHistory[];
  /**
   * Every recorded decision of the task, oldest first (`x-ofs.decisions`, `exec/decisions.ts`):
   * one without `changedBy` is open. Absent while the task has recorded none, and from
   * `taskDetail` itself: `withTaskDecisions` adds them, loading the reader lazily.
   */
  decisions?: TaskDecision[];
  /**
   * The latest list of criteria a worker proposed for the task (docs/review.md): the list, who
   * proposed it (role or worker, adapter, model), the gate that approves it and whether it still
   * waits there. Absent for a task nothing was proposed for.
   */
  criteriaProposal?: CriteriaProposal & { waiting: boolean };
  /**
   * The digest of the factory's files as they are now, when the unfinished task runs on others
   * (`withPresentFactory`). Absent for a factory read from a branch, whose task stays on a commit,
   * and while the files do not validate.
   */
  factoryNow?: string;
  /** Why the unfinished task cannot go on: no copy of its factory this version can read. */
  factoryProblem?: string;
  /** The task's workspace folder. */
  workspace: string;
  /** The task's git worktrees: repository, branch, worktree path, base and head commits. */
  repositories: TaskWorktree[];
  /** The newest version of each document attached to the task (docs/execution.md). */
  documents: DocumentVersion[];
  /** What a command stage listed and could not attach, and why; absent when there is nothing. */
  documentsLeftOut?: DocumentLeftOut[];
  /**
   * The conversations a person wrote into (`ofs say`, docs/execution.md): their messages and
   * those conversations' turns, in log order. Absent for a task nobody wrote to.
   */
  thread?: ThreadEntry[];
  /**
   * What was done to the task from outside the factory (`ofs note`), oldest first.
   * Absent for a task with nothing recorded.
   */
  interventions?: Intervention[];
  /**
   * The retries and cancels a delegate gave (`ofs retry --as`, `ofs cancel --as`), oldest first.
   * Absent for a task without any.
   */
  delegated?: DelegatedCommand[];
  /**
   * What was found in the task's change after it was merged (`ofs qa`), by the number of the
   * check, a corrected one as it was corrected. Absent for a task nobody checked.
   */
  qa?: QaCheck[];
  /** `x-ofs.finally` steps of the task's end that did not succeed (empty when all did). */
  finallyProblems: FinallyStepSummary[];
  /**
   * What the task's agent turns cost: what the adapters reported, what the runtime estimated for
   * turns that reported none, and how many turns reported neither. Absent when the caller asked
   * for no transcript cost (`TaskDetailOptions.transcriptCost`).
   */
  cost?: TurnCostTotals;
  /**
   * Every completed agent turn of the task, in log order, with the reasoning level its agent
   * reported for it and who decided it, or "not reported" (`turn-cost.ts`). Kept apart from
   * `effort`, the level the task asked for. Absent when the caller asked for none
   * (`TaskDetailOptions.reportedEffort`): the control room reads it per turn from the events.
   */
  reportedEffort?: TurnEffort[];
  /**
   * Every check the runtime ran for the task, in log order, with the place it ran at. Absent when
   * none ran, and when the caller asked for no effort of each turn
   * (`TaskDetailOptions.reportedEffort`).
   */
  checkRuns?: CheckRunPlace[];
  /**
   * How long the task's completed agent turns took together, judge turns included, and how many of
   * them recorded no time. Absent when the caller asked for no effort of each turn
   * (`TaskDetailOptions.reportedEffort`): the control room folds it from the events, as the cost.
   */
  agentTime?: AgentTime;
  /**
   * From the start of the task (`task.created`) to its end, or to now while it has none, waiting
   * included. There when `agentTime` is.
   */
  durationMs?: number;
  /**
   * The findings of the last run of a check or a command stage that declares `findings: true`
   * (docs/guarantees.md), and how many such runs the task has had. Absent for a task without any.
   */
  findings?: TaskFindings;
  /**
   * The requests of the task's agents that the permission policy refused, by reason
   * (`exec/refusals.ts`). Absent when none was, and when the caller asked for no effort of each
   * turn (`TaskDetailOptions.reportedEffort`): the control room reads them per visit.
   */
  refusals?: TaskRefusals;
}

/**
 * The `x-ofs.finally` steps of the task's last end that did not succeed, from the log: a step
 * that failed, timed out or could not be started, one that started and has no end (the process
 * died while it ran, and it is not run again), and one that was not run because the factory's
 * files changed before it started. A failed cleanup is not silent.
 */
function finallyProblems(store: Store, taskId: string): FinallyStepSummary[] {
  // The task page is polled, so this reads the few types that decide it, not the whole log.
  const events = store.eventsOf(taskId, FINALLY_LOG_TYPES);
  const end = lastEnd(events);
  if (end === undefined) return [];
  const out = new Map<string, FinallyStepSummary>();
  for (const event of events) {
    if (event.type === "finally.started" && event.payload.endSeq === end.seq) {
      out.set(event.payload.step, {
        name: event.payload.step,
        end: end.end,
        result: "started",
        reason:
          "the step started and has no end in the log: the process died while it ran, and the runtime does not run it again",
      });
    } else if (
      event.type === "finally.not_run" &&
      event.payload.endSeq === end.seq
    ) {
      // A later start of the step replaces this: the files came back and it was run.
      for (const name of event.payload.steps)
        out.set(name, {
          name,
          end: end.end,
          result: "not-run",
          reason: event.payload.reason,
        });
    } else if (
      event.type === "finally.ended" &&
      event.payload.endSeq === end.seq
    ) {
      if (event.payload.result === "success") out.delete(event.payload.step);
      else {
        const step: FinallyStepSummary = {
          name: event.payload.step,
          end: end.end,
          result: event.payload.result,
          exitCode: event.payload.exitCode,
        };
        if (event.payload.reason !== undefined)
          step.reason = event.payload.reason;
        out.set(event.payload.step, step);
      }
    }
  }
  return [...out.values()];
}

/** What a caller of `taskDetail` (and of `getTask`, which passes them on) may choose. */
export interface TaskDetailOptions {
  /** `false` skips the cost sum, which reads every turn's full transcript. */
  transcriptCost?: boolean;
  /**
   * `false` skips the effort and the time of each turn and the refused requests, which read every
   * completed turn's event and every decided request's.
   */
  reportedEffort?: boolean;
  /**
   * The reader's clock in ms, for gate ages and the staleness of a gate's note. The store's own
   * clock without it; a server that answers several endpoints from one clock passes that clock,
   * so the note it shows on a task page is as stale as the one it shows in the inbox.
   */
  now?: number;
}

/** Puts on each gate what its policy would have done, when it has one (docs/autonomy.md). */
function noteAssessments(
  store: Store,
  taskId: string,
  gates: TaskDetail["gates"],
): void {
  for (const { payload } of store.eventsOf(taskId, ["autonomy.assessed"])) {
    const assessed = gates.find((g) => g.id === payload.gateId);
    if (assessed !== undefined) assessed.assessment = payload;
  }
}

/** The documents its command stages could not attach, or no field at all. */
function taskDocumentsLeftOut(
  store: Store,
  taskId: string,
): Pick<TaskDetail, "documentsLeftOut"> {
  const leftOut = documentsLeftOut(store, taskId);
  return leftOut.length === 0 ? {} : { documentsLeftOut: leftOut };
}

/** That its delivery had nothing to deliver, or no field at all: also with a pull request. */
function nothingDelivered(
  store: Store,
  { id, delivery }: TaskSummary,
): Pick<TaskDetail, "nothingDelivered"> {
  if (delivery !== undefined) return {};
  const nothing = taskNothing(workEvents(store, id, ["deliver.nothing"]));
  return nothing === undefined ? {} : { nothingDelivered: nothing };
}

/** That none are recorded, for a task without states in a factory that gave others some. */
const noStates = (
  store: Store,
  { states }: TaskSummary,
): Pick<TaskDetail, "states"> =>
  states === undefined && store.anyEventWith("task.created", '"states":[')
    ? { states: { states: [] } }
    : {};

/** The rounds of a task that was opened again, as the field of its detail. */
function roundsOf(
  store: Store,
  taskId: string,
  now: number,
): Pick<TaskDetail, "rounds"> {
  const rounds = taskRounds(store, taskId, now);
  return rounds.length === 0 ? {} : { rounds };
}

/** The event that ends a task, whichever end it reaches. */
const END_EVENTS = ["task.completed", "task.failed", "task.cancelled"] as const;

/**
 * From the creation of the task to the end it is at, or to `now` while it is at none; without the
 * time between two rounds, in which it was over.
 */
function taskDuration(store: Store, task: TaskRecord, now: number): number {
  const rounds = taskRounds(store, task.id, now);
  if (rounds.length > 0)
    return rounds.reduce((sum, { durationMs }) => sum + durationMs, 0);
  const ended = TERMINAL_STATUSES.includes(task.status)
    ? store.eventsOf(task.id, END_EVENTS).at(-1)?.time
    : undefined;
  const end = ended === undefined ? now : Date.parse(ended);
  return Math.max(0, end - task.createdAt);
}

/** Adds what the task's turns say: the effort of each, their time, and the requests refused. */
function noteTurns(
  detail: TaskDetail,
  store: Store,
  task: TaskRecord,
  now: number,
): void {
  const turns = store.eventsOf(detail.id, [
    "turn.started",
    "turn.completed",
    "turn.corrected",
  ]);
  detail.reportedEffort = turnEfforts(turns);
  detail.agentTime = agentTimeOf(
    turns.flatMap((turn) =>
      turn.type === "turn.completed" ? [turn.payload] : [],
    ),
  );
  detail.durationMs = taskDuration(store, task, now);
  const checks = checkRunPlaces(store.eventsOf(detail.id, ["check.ran"]));
  if (checks.length > 0) detail.checkRuns = checks;
  const refusals = taskRefusals(store, detail.id);
  if (refusals !== undefined) detail.refusals = refusals;
}

/**
 * A task's detail. `transcriptCost: false` skips the cost sum, which reads every turn's full
 * transcript (the control room computes cost from the events instead).
 */
export function taskDetail(
  entry: RegisteredFactory,
  store: Store,
  task: TaskRecord,
  options: TaskDetailOptions = {},
): TaskDetail {
  const position = store.getPosition(task.id);
  const now = options.now ?? store.now();
  const summary = taskSummary(entry, task, store);
  // Each gate names the task's key and name beside its id, as `ofs gates` does (403). Only
  // an open gate can carry a note (the answer ends it), so an answered one is not read for.
  const answers = store.eventsOf(task.id, ["gate.answered"]);
  const gates = store.listGates({ taskId: task.id }).map((g) => {
    if (g.status === "open") {
      const note = gateNoteView(store, g, now);
      return gateSummary(entry, g, now, summary, note);
    }
    const answered = gateSummary(entry, g, now, summary);
    noteActor(answered, gateAnswerActor(answers, g.id));
    const approval = gateApproval(answers, g.id);
    if (approval !== undefined) {
      answered.approval = approval;
      answered.answerer = approvalText(approval);
    }
    return answered;
  });
  noteAssessments(store, task.id, gates);
  const stage = phaseStage(position.phase);
  const taskPosition: TaskPosition = {
    scopes: position.stack.map((f: Frame) => f.scope),
    phase: position.phase.kind,
  };
  if (stage !== undefined) taskPosition.stage = stage;
  const detail: TaskDetail = {
    ...summary,
    position: taskPosition,
    // A gate of a finished task (cancelled at the gate, for example) can no longer be answered.
    openGates: TERMINAL_STATUSES.includes(task.status)
      ? []
      : gates.filter((g) => g.status === "open"),
    gates,
    outputs: store.outputs(task.id),
    visits: store.visits(task.id),
    workspace: taskWorkspacePath(store.paths, task.id),
    // The worktrees and the branch of each as the task's own log records them, never the
    // manifest's: the hint `ofs show` prints must name the branch the delivery pushes (404).
    repositories: taskWorktrees(
      taskWorkspacePath(store.paths, task.id),
      loggedWorktrees(store, task.id),
    ),
    documents: storedDocuments(store, task.id),
    ...taskDocumentsLeftOut(store, task.id),
    finallyProblems: finallyProblems(store, task.id),
    ...taskInterventions(store, task.id),
    ...delegatedCommands(store, task.id),
    ...taskQa(store, task.id),
    ...taskFindings(store, task.id),
    ...nothingDelivered(store, summary),
    ...noStates(store, summary),
    ...roundsOf(store, task.id, now),
    ...startedByQueue(store, task.id),
  };
  if (task.result !== undefined) detail.result = task.result;
  const runTo = taskRunTo(store, task.id);
  if (runTo !== undefined) detail.runTo = runTo;
  const thread = messageThread(store, task.id);
  if (thread !== undefined) detail.thread = thread;
  const criteriaEvents = store.eventsOf(task.id, CRITERIA_EVENTS);
  const { criteria, change } = criteriaInForce(criteriaEvents);
  if (criteria.length > 0) detail.criteria = criteria;
  const proposal = criteriaProposal(criteriaEvents);
  if (change !== undefined) detail.criteriaChange = change;
  if (proposal !== undefined) detail.criteriaProposal = proposal;
  if (change !== undefined || proposal !== undefined)
    detail.criteriaHistory = criteriaHistory(criteriaEvents);
  if (options.reportedEffort !== false) noteTurns(detail, store, task, now);
  if (options.transcriptCost === false) return detail;
  detail.cost = sumTurnCosts(store.turns(task.id).map((turn) => turn.usage));
  return detail;
}

/**
 * The detail with the task's recorded decisions (`x-ofs.decisions`, `exec/decisions.ts`). That
 * module is loaded only for a task whose log holds a recorded list: most factories record none.
 */
export async function withTaskDecisions(
  runtime: Parameters<typeof locateTask>[0],
  detail: TaskDetail,
): Promise<TaskDetail> {
  const { store } = locateTask(runtime, detail.id);
  const recorded = store
    .eventsOf(detail.id, ["output.accepted"])
    .some((event) => event.payload.decisions === true);
  if (!recorded) return detail;
  const { DECISION_EVENTS, taskDecisions } = await import(
    "../exec/decisions.js"
  );
  const all = taskDecisions(store.eventsOf(detail.id, DECISION_EVENTS));
  return all.length === 0 ? detail : { ...detail, decisions: all };
}
