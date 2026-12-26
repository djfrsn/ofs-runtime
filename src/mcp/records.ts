/**
 * Compact, agent-facing shapes of the runtime API's records. Long texts are cut so a tool result
 * stays small; every gate carries the command the human runs and the statement that the agent
 * must not run it.
 */
import { noteActor, type Actor } from "../exec/actor.js";
import type { BranchChoiceView } from "../exec/branch-choice-types.js";
import type { FactorySourceRecord } from "../exec/factory-source-types.js";
import type { TaskResolution } from "../exec/resolution.js";
import { statesLine } from "../exec/states-text.js";
import {
  costTotalsText,
  turnEffortLine,
  turnEffortsText,
} from "../exec/turn-cost.js";
import type { GateSummary, TaskDetail, TaskSummary } from "../runtime/api.js";
import { getTask, withTaskDecisions } from "../runtime/read.js";
import type { Json } from "../model/types.js";

/** Said with every open gate. */
export const HUMAN_ONLY_NOTE =
  "Only the human answers a gate, by running the command in their own terminal. Do not run it yourself, " +
  "do not answer on their behalf, and do not treat your own judgment as their answer: show them the question, " +
  "what was presented, the allowed answers and the command.";

/** Cuts a text to `max` characters (marking the cut). */
export function cut(text: string, max: number): string {
  const t = text.trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

/** A JSON value with every string cut to `max` characters and at most `maxItems` array items. */
function bounded(value: Json, max = 1500, maxItems = 50): Json {
  if (typeof value === "string") return cut(value, max);
  if (Array.isArray(value)) {
    const items = value
      .slice(0, maxItems)
      .map((v) => bounded(v, max, maxItems));
    if (value.length > maxItems)
      items.push(`… ${value.length - maxItems} more items`);
    return items;
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, Json> = {};
    for (const [k, v] of Object.entries(value))
      out[k] = bounded(v, max, maxItems);
    return out;
  }
  return value;
}

export interface AgentGate {
  gateId: string;
  factory: string;
  taskId: string;
  /**
   * The ticket key of the gate's task, beside its id: which slice of the plan the gate belongs to
   * (`ofs run --ticket`). Absent when the task carries none.
   */
  ticket?: string;
  /** The friendly label of the gate's task (`ofs run --name`). Absent when it has none. */
  name?: string;
  stage: string;
  gate: string;
  question: string;
  presented: string;
  /** Allowed answers, or a description of the free-text answer the gate expects. */
  allowedAnswers: string[] | { freeText: string };
  ageSeconds: number;
  openedAt: string;
  /** The commands the human runs, one per allowed answer. */
  humanRunsOneOf: string[];
  /**
   * The standing statement that only the human answers a gate. It was called `note` until the
   * note of `ofs gate note` took that name (decision 393): one record cannot have two fields
   * called `note`, and the note is the one a reader looks for under that name.
   */
  humanAnswersOnly: string;
  /**
   * Who is looking at this gate and what they are doing, when someone said so (`ofs gate note`,
   * docs/cli.md). It is a record, not a claim on the gate: it neither answers it nor keeps anyone
   * from answering, and **this server cannot write one** — only the CLI does.
   */
  note?: AgentGateNote;
}

/** The note on a gate, as an agent-facing record carries it. */
interface AgentGateNote {
  /** `human` for a person, `delegate` for a delegate of one. */
  by: string;
  delegate?: string;
  text: string;
  at: string;
  /** True when the note is older than the machine's limit (docs/config.md). */
  stale: boolean;
  /** Who wrote it, as its event records them (docs/events.md). */
  actor?: Actor;
}

/** The gate's note for an agent, or nothing when no note stands on it. */
function agentGateNote(gate: GateSummary): AgentGateNote | undefined {
  const { note } = gate;
  if (note === undefined) return undefined;
  const out: AgentGateNote = {
    by: note.by,
    text: cut(note.text, 500),
    at: note.at,
    stale: note.stale,
  };
  if (note.delegate !== undefined) out.delegate = note.delegate;
  noteActor(out, note.actor);
  return out;
}

export function agentGate(gate: GateSummary): AgentGate {
  const note = agentGateNote(gate);
  const out: AgentGate = {
    gateId: gate.id,
    factory: gate.factory.name,
    taskId: gate.taskId,
    stage: gate.stage,
    gate: gate.gate,
    question: cut(gate.question, 4000),
    presented: cut(gate.presented, 4000),
    allowedAnswers:
      gate.answers && gate.answers.length > 0
        ? gate.answers
        : { freeText: cut(gate.expectedOutputs, 500) },
    ageSeconds: gate.ageSeconds,
    openedAt: gate.openedAt,
    humanRunsOneOf: gate.answerCommands,
    humanAnswersOnly: HUMAN_ONLY_NOTE,
  };
  if (gate.ticket !== undefined) out.ticket = gate.ticket;
  if (gate.name !== undefined) out.name = gate.name;
  if (note !== undefined) out.note = note;
  return out;
}

export interface AgentTask {
  taskId: string;
  factory: string;
  status: TaskSummary["status"];
  request: string;
  createdAt: string;
  updatedAt: string;
  entryStage?: string;
  failureReason?: string;
  /**
   * The ticket key of the task (`ofs run --ticket`, `start_task`'s `ticket`): the slice of the
   * plan it is. It names the task wherever a task id does. Absent when it carries none.
   */
  ticket?: string;
  /** The friendly label of the task (`ofs run --name`, `start_task`'s `name`). Absent without one. */
  name?: string;
  /** `waiting_retry`: when it goes on: the next run of its command, or the next try of its agent. */
  retryDueAt?: string;
  /** `waiting_retry`: what it waits for: the words of its command, or the usage limit of its agent. */
  waiting?: string;
  /**
   * What a person recorded when they finished this failed or cancelled task by hand
   * (`ofs resolve`, 335). The status is unchanged: the factory did not finish it.
   */
  resolved?: TaskResolution;
  /** The pull request the runtime delivered for the task (docs/delivery.md). */
  pullRequest?: {
    url: string;
    number: number;
    base: string;
    draft: boolean;
    /** The pull requests of its stack, bottom to top; absent when it is in no stack. */
    stack?: string[];
  };
  /** The task this one was started on top of (`ofs run --onto`), when it is on top of one. */
  onto?: string;
  /** The branch it lands on, and starts from without `startBranch`; absent on the default branch. */
  targetBranch?: string;
  /** The branch it starts from, where it lands on another. */
  startBranch?: string;
  /** What a model chose for its branch, and why, when the task asked for that; else absent. */
  branchChoice?: BranchChoiceView;
  /**
   * The reasoning level the task asked for, per role (`ofs run --effort`, `start_task`'s
   * `effort`), when it asked for one.
   */
  effort?: Record<string, string>;
  /**
   * Where the task's factory was read from (the working tree or a branch, the commit, and for
   * the working tree its state), from its `task.created`; absent for a task created before it
   * was recorded (414).
   */
  factorySource?: FactorySourceRecord;
  /** Who created the task (docs/events.md); absent for one from before that was recorded. */
  createdBy?: Actor;
  /**
   * The last state of its factory it has reached and how much of the next is green, in words
   * (docs/execution.md, "States of a task"). Absent when the factory names no states.
   */
  state?: string;
}

/** How far the task is in its factory's states, in words, or no field at all. */
function stateOf({ states }: TaskSummary): Pick<AgentTask, "state"> {
  const state = statesLine(states);
  return state === undefined ? {} : { state };
}

/** Where the task's work started, and what it lands on, as far as its log says. */
const startOf = ({
  onto,
  targetBranch,
  startBranch,
  branchChoice,
}: TaskSummary): Pick<
  AgentTask,
  "onto" | "targetBranch" | "startBranch" | "branchChoice"
> => ({
  ...(onto !== undefined && { onto: onto.task }),
  ...(targetBranch !== undefined && { targetBranch }),
  ...(startBranch !== undefined && { startBranch }),
  ...(branchChoice !== undefined && { branchChoice }),
});

export function agentTask(task: TaskSummary, requestMax = 300): AgentTask {
  const out: AgentTask = {
    taskId: task.id,
    factory: task.factory.name,
    status: task.status,
    request: cut(task.request, requestMax),
    createdAt: task.createdAt,
    updatedAt: task.updatedAt,
  };
  if (task.ticket !== undefined) out.ticket = task.ticket;
  if (task.name !== undefined) out.name = task.name;
  // A waiting task needs nothing done to it; the time says when it goes on by itself.
  if (task.retryDueAt !== undefined) out.retryDueAt = task.retryDueAt;
  if (task.waiting !== undefined) out.waiting = task.waiting;
  if (task.resolved !== undefined) {
    out.resolved = { ...task.resolved, note: cut(task.resolved.note, 2000) };
  }
  if (task.entryStage !== undefined) out.entryStage = task.entryStage;
  Object.assign(out, startOf(task));
  if (task.effort !== undefined) out.effort = task.effort;
  if (task.factorySource !== undefined)
    out.factorySource = { ...task.factorySource };
  if (task.createdBy !== undefined) out.createdBy = task.createdBy;
  Object.assign(out, stateOf(task));
  if (task.delivery !== undefined) {
    out.pullRequest = {
      url: task.delivery.url,
      number: task.delivery.number,
      base: task.delivery.base,
      draft: task.delivery.draft,
    };
    if (task.stack !== undefined) out.pullRequest.stack = task.stack.urls;
  }
  if (task.failureReason !== undefined)
    out.failureReason = cut(task.failureReason, 2000);
  return out;
}

/** What `status` means, in one sentence, for the agent to relay. */
export function statusMeaning(status: TaskSummary["status"]): string {
  switch (status) {
    case "queued":
      return "Waiting for a runner (`ofs start`) to pick it up.";
    case "running":
      return "A runner is working on it.";
    case "waiting_gate":
      return "Stopped at a gate: it waits for the human to answer in their terminal.";
    case "waiting_retry":
      return "A command stage asked to be run again later, or the task's agent has reached its usage limit (`waiting` says which): it goes on by itself when the time comes, and nobody has to do anything.";
    case "completed":
      return "Finished.";
    case "failed":
      return "Failed; the human decides whether to retry it from their terminal.";
    case "cancelled":
      return "Cancelled by the human.";
  }
}

/** An answered gate of a task: which one, the answer chosen and who answered. */
interface AnsweredGate {
  gateId: string;
  stage: string;
  gate: string;
  choice?: string;
  /** The kind of answerer: `human`, `delegate`, or `approval` for an approval at an earlier gate. */
  answeredBy?: string;
  /** The approval that answered, when `answeredBy` is `approval`: no person answered this gate. */
  approval?: GateSummary["approval"];
  /** The delegate that answered, when `answeredBy` is `delegate`; it answered through the CLI. */
  delegate?: string;
  /** Who answered, in words: `foreman-bot (delegate)`, or the plain `answeredBy` for a person. */
  answerer?: string;
  /** Who answered, as the event records them (docs/events.md). */
  actor?: Actor;
}

/** A task, what its status means, where it is and the gate it waits at. */
interface AgentTaskState extends AgentTask {
  /** The criteria in force, when it has any: `start_task`'s `criteria`, or an answer's in their place. */
  criteria?: TaskDetail["criteria"];
  /** The answer at a gate `criteria` come from: the gate, the answerer and the time; absent while none changed them. */
  criteriaChange?: TaskDetail["criteriaChange"];
  /** The task's recorded decisions, oldest first; one without `changedBy` is open. Absent without any. */
  decisions?: TaskDetail["decisions"];
  /** The latest criteria the factory proposed, and whether they still wait at their gate (docs/review.md). */
  criteriaProposal?: TaskDetail["criteriaProposal"];
  meaning: string;
  position: TaskDetail["position"];
  /** How far the task runs, who said so and the gates that answered (docs/execution.md); absent when no answer says. */
  runTo?: TaskDetail["runTo"];
  openGate: AgentGate | null;
  moreOpenGates?: AgentGate[];
}

/** A task's state with its answered gates, accepted outputs, visits, result and cost. */
interface AgentTaskProgress extends AgentTaskState {
  answeredGates: AnsweredGate[];
  outputs: TaskDetail["outputs"];
  visits: TaskDetail["visits"];
  result?: Json;
  /** Sum of the cost the adapters reported, in USD; absent when none reported one. */
  costUsd?: number;
  /**
   * Sum of the cost the runtime estimated for turns whose adapter reported none, in USD. It is
   * **not** a reported cost and is never part of `costUsd`.
   */
  estimatedCostUsd?: number;
  /** What the turns cost, in words: what was reported, what was estimated, what was neither. */
  cost?: string;
  /**
   * The reasoning levels the agents reported for the task's turns, counted, in words
   * (`medium (default) on 3 turns`). Absent before a turn ends. Not the level the task asked
   * for, which is `effort`.
   */
  reportedEffort?: string;
  /**
   * Every completed turn in log order with the level its agent reported, one line each
   * (`stage implement, attempt 1: claude-code/opus, effort high (selected)`). Absent before a
   * turn ends.
   */
  turnEffort?: string[];
  /** The findings of the last run that recorded any, and how many runs did (docs/guarantees.md). */
  findings?: TaskDetail["findings"];
  /** Every state of its factory with its parts, and its marks; no state for a task from before them. */
  states?: TaskDetail["states"];
  /** That the last delivery had nothing to deliver, and the base's commit that holds the work. */
  nothingDelivered?: TaskDetail["nothingDelivered"];
}

/** The effort of the task's turns, counted and per turn, as `get_task` carries them. */
function effortOf(
  turns: TaskDetail["reportedEffort"],
): Pick<AgentTaskProgress, "reportedEffort" | "turnEffort"> {
  if (turns === undefined || turns.length === 0) return {};
  return {
    reportedEffort: turnEffortsText(turns),
    turnEffort: turns.map(turnEffortLine),
  };
}

/** That a task's delivery had nothing to deliver, or no field at all. */
const nothingOf = ({
  nothingDelivered,
}: Pick<TaskDetail, "nothingDelivered">): Pick<
  TaskDetail,
  "nothingDelivered"
> => (nothingDelivered === undefined ? {} : { nothingDelivered });

/** Every state of the task with its parts, or no field at all. */
const statesOf = ({ states }: TaskDetail): Pick<TaskDetail, "states"> =>
  states === undefined ? {} : { states };

/** What `get_task` returns. */
export interface AgentTaskDetail extends AgentTaskProgress {
  workspace: string;
}

function answeredGate(g: GateSummary): AnsweredGate {
  const out: AnsweredGate = { gateId: g.id, stage: g.stage, gate: g.gate };
  if (g.choice !== undefined) out.choice = g.choice;
  if (g.answeredBy !== undefined) out.answeredBy = g.answeredBy;
  if (g.delegate !== undefined) out.delegate = g.delegate;
  if (g.answerer !== undefined) out.answerer = g.answerer;
  if (g.approval !== undefined) out.approval = g.approval;
  noteActor(out, g.actor);
  return out;
}

export function agentTaskDetail(task: TaskDetail): AgentTaskDetail {
  const criteria =
    task.criteria === undefined ? {} : { criteria: task.criteria };
  const outputs: TaskDetail["outputs"] = {};
  for (const [stage, o] of Object.entries(task.outputs))
    outputs[stage] = { visit: o.visit, outputs: bounded(o.outputs) };
  const answered = task.gates
    .filter((g) => g.status === "answered")
    .map(answeredGate);
  const [firstOpen, ...moreOpen] = task.openGates;
  const state: AgentTaskState = {
    ...agentTask(task, 2000),
    ...criteria,
    meaning: statusMeaning(task.status),
    position: task.position,
    openGate: firstOpen ? agentGate(firstOpen) : null,
  };
  if (task.criteriaChange !== undefined)
    state.criteriaChange = task.criteriaChange;
  if (task.decisions !== undefined) state.decisions = task.decisions;
  if (task.runTo !== undefined) state.runTo = task.runTo;
  if (task.criteriaProposal !== undefined)
    state.criteriaProposal = task.criteriaProposal;
  if (moreOpen.length > 0) state.moreOpenGates = moreOpen.map(agentGate);
  const progress: AgentTaskProgress = {
    ...state,
    answeredGates: answered,
    outputs,
    visits: task.visits,
  };
  if (task.result !== undefined) progress.result = bounded(task.result);
  if (task.cost !== undefined && task.cost.turns > 0) {
    if (task.cost.reportedUsd !== undefined)
      progress.costUsd = task.cost.reportedUsd;
    if (task.cost.estimatedUsd !== undefined)
      progress.estimatedCostUsd = task.cost.estimatedUsd;
    progress.cost = costTotalsText(task.cost);
  }
  if (task.findings !== undefined) progress.findings = task.findings;
  return {
    ...progress,
    ...statesOf(task),
    ...nothingOf(task),
    ...effortOf(task.reportedEffort),
    workspace: task.workspace,
  };
}

/** What `get_task` returns for a task named by id or ticket key, its recorded decisions included. */
export async function agentTaskRecord(
  runtime: Parameters<typeof getTask>[0],
  named: string,
): Promise<AgentTaskDetail> {
  const task = getTask(runtime, named);
  return agentTaskDetail(await withTaskDecisions(runtime, task));
}
