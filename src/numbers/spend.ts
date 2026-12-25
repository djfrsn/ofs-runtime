/**
 * What the agents' turns cost over time, and what a finished task and a merged pull request cost:
 * the fold of one task's turns, pull request and merge from its events. `spend-report.ts` sums
 * them over a range.
 *
 * Nothing here adds a reported cost to an estimated one (decision 362): every sum is a `CostSum`,
 * which keeps the two apart and counts the turns that have neither.
 *
 * A **merge** is read from where a factory records it: an accepted output of a stage whose
 * `result` is `merged` (`output.accepted`, written by a landing command such as
 * `factory/land/queue.mjs`, 833). The runtime itself asks no forge, so a factory without such
 * a stage records no merge, and a task of it is never counted as merged. `deliver.synced` with the
 * outcome `merged` is the task's branch taking its target in, and is not read here.
 */
import {
  emptySessionTotals,
  enterSession,
  takeTurnCost,
  type SessionTotals,
} from "../model/session-total.js";
import type { TurnTime } from "../model/agent-time.js";
import { turnTimeOf } from "./agent-time.js";
import { CORRECTION_TYPE, correctionOf } from "./corrections.js";
import type { NumbersEvent } from "./facts.js";
import { fieldsOf, finiteOf, numberOf, takeName, textOf } from "./payload.js";
import {
  emptySendBacks,
  foldSendBack,
  SEND_BACK_EVENT_TYPES,
  type SendBacks,
} from "./sent-back.js";

/** Event types `foldTaskSpend` reads. Readers may fetch only these. */
export const SPEND_EVENT_TYPES: readonly string[] = [
  "task.created",
  "task.renamed",
  "session.configured",
  "session.started",
  "session.resumed",
  "turn.completed",
  CORRECTION_TYPE,
  "output.accepted",
  "deliver.pull_request",
  ...SEND_BACK_EVENT_TYPES,
];

/**
 * One agent turn that returned: when, who ran it, and what the log holds of its cost and time
 * (`durationMs` and `toolMs`, each absent where the log does not say).
 */
export interface TurnSpend extends TurnTime {
  /** The id of the `turn.completed` event, which a correction names. */
  id?: string;
  /** The agent session it ran in, where the log's session events say. */
  session?: string;
  /** Time of the `turn.completed` event, in ms. */
  at: number;
  /** `stage`, `edge`, `gate` or `judge`. A judge's turn is a scorer's. */
  kind: string;
  worker?: string;
  adapter?: string;
  /** What the turn's last correction says, else what its event names. */
  model?: string;
  /** The stage the turn was for; absent where its event names none. */
  stage?: string;
  visit?: number;
  /**
   * The turn's `usage` as the log holds it, read by `addTurnCost`; only a cost that was recorded
   * as the whole total of its session is replaced by the turn's own share.
   */
  usage: unknown;
  /** How much more than its own share was recorded for the turn; absent when nothing was. */
  overUsd?: number;
}

/** The pull request a task's delivery opened or updated last. */
interface PullRequestSeen {
  number: number;
  /** Its public address on the forge; absent when the log holds none that is `https`. */
  url?: string;
}

/** What the spend report needs of one task, folded from its events in log order. */
export interface TaskSpend {
  taskId: string;
  /** The first line of the request, at most 200 characters. */
  title?: string;
  /** The newest: `ofs run --name`, or `ofs rename` after it. */
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  ticket?: string;
  /** The automation whose poll trigger started the task; absent for a task somebody started. */
  automation?: string;
  turns: TurnSpend[];
  /** The agent sessions of its conversations, and what each has cost so far. */
  sessions: SessionTotals;
  /** How often the task was sent back, folded as `TaskFacts` folds it. */
  sendBacks: SendBacks;
  pullRequest?: PullRequestSeen;
  /** Set once a stage's accepted output said `result: merged`. */
  merged?: { at: string; commit?: string };
}

export function emptyTaskSpend(taskId: string): TaskSpend {
  return {
    taskId,
    turns: [],
    sessions: emptySessionTotals(),
    sendBacks: emptySendBacks(),
  };
}

const TITLE_CHARS = 200;

function titleOf(request: string): string {
  const line = request.trim().split("\n")[0] ?? "";
  return line.length > TITLE_CHARS
    ? `${line.slice(0, TITLE_CHARS - 1)}…`
    : line;
}

function foldCreated(task: TaskSpend, event: NumbersEvent): void {
  const payload = fieldsOf(event.payload);
  const request = textOf(payload["request"]);
  if (request !== undefined) task.title = titleOf(request);
  takeName(task, payload);
  const ticket = textOf(payload["ticket"]);
  if (ticket !== undefined) task.ticket = ticket;
  const automation = textOf(fieldsOf(payload["trigger"])["automation"]);
  if (automation !== undefined) task.automation = automation;
}

/** A conversation is in a session from here on: opened, resumed or loaded. */
function foldSession(task: TaskSpend, event: NumbersEvent): void {
  const payload = fieldsOf(event.payload);
  enterSession(
    task.sessions,
    textOf(payload["sessionKey"]) ?? "",
    textOf(payload["sessionId"]) ?? null,
    event.type === "session.configured" && payload["action"] === "load",
  );
}

/** Gives the turn its own share of the cost its event holds (`src/model/session-total.ts`). */
function takeShare(task: TaskSpend, turn: TurnSpend, sessionKey: string): void {
  const usage = fieldsOf(turn.usage);
  const costUsd = finiteOf(usage["costUsd"]);
  if (costUsd === undefined) return;
  const share = takeTurnCost(
    task.sessions,
    sessionKey,
    costUsd,
    finiteOf(usage["sessionCostUsd"]),
  );
  if (share === costUsd) return;
  turn.usage = { ...usage, costUsd: share };
  turn.overUsd = costUsd - share;
}

/** The model a completed turn of the task ran on, told later. */
function foldCorrection(task: TaskSpend, event: NumbersEvent): void {
  const correction = correctionOf(event);
  if (correction === undefined) return;
  const turn = task.turns.find(({ id }) => id === correction.turn);
  if (turn !== undefined) turn.model = correction.model;
}

function foldTurn(task: TaskSpend, event: NumbersEvent): void {
  const at = Date.parse(event.time);
  if (Number.isNaN(at)) return;
  const payload = fieldsOf(event.payload);
  const turn: TurnSpend = {
    at,
    kind: textOf(payload["kind"]) ?? "stage",
    usage: payload["usage"],
    ...turnTimeOf(payload),
  };
  for (const key of ["id", "worker", "adapter", "model", "stage"] as const)
    if (event[key] !== undefined) turn[key] = event[key];
  const sessionKey = textOf(payload["sessionKey"]) ?? "";
  const session = task.sessions.current.get(sessionKey) ?? undefined;
  if (session !== undefined) turn.session = session;
  takeShare(task, turn, sessionKey);
  const visit = numberOf(payload["visit"]);
  if (visit !== undefined) turn.visit = visit;
  task.turns.push(turn);
}

function foldPullRequest(task: TaskSpend, event: NumbersEvent): void {
  const payload = fieldsOf(event.payload);
  const number = finiteOf(payload["number"]);
  if (number === undefined) return;
  const seen: PullRequestSeen = { number };
  const url = textOf(payload["url"]);
  if (url !== undefined && url.startsWith("https://")) seen.url = url;
  task.pullRequest = seen;
}

function foldAccepted(task: TaskSpend, event: NumbersEvent): void {
  const outputs = fieldsOf(fieldsOf(event.payload)["outputs"]);
  if (outputs["result"] !== "merged") return;
  const commit = textOf(outputs["commit"]);
  task.merged =
    commit === undefined || commit === ""
      ? { at: event.time }
      : { at: event.time, commit };
}

/** Folds one event into `task` (mutates and returns it). Events must come in log order. */
export function foldTaskSpend(task: TaskSpend, event: NumbersEvent): TaskSpend {
  foldSendBack(task.sendBacks, event);
  switch (event.type) {
    case "task.created":
      foldCreated(task, event);
      break;
    case "task.renamed":
      takeName(task, event.payload);
      break;
    case "turn.completed":
      foldTurn(task, event);
      break;
    case "session.configured":
    case "session.started":
    case "session.resumed":
      foldSession(task, event);
      break;
    case CORRECTION_TYPE:
      foldCorrection(task, event);
      break;
    case "deliver.pull_request":
      foldPullRequest(task, event);
      break;
    case "output.accepted":
      foldAccepted(task, event);
      break;
    default:
      break;
  }
  return task;
}

/** What each number of the spend report means, as `spend-report.ts` computes it. */
export const SPEND_DEFINITIONS = {
  spend:
    "The sum of usage.costUsd over every agent turn that returned in the range, of tasks that finished and of tasks that did not, judge turns included. A turn whose adapter reported no cost is never counted as zero, so the sum is a lower bound wherever a turn has none; a cost the runtime estimated from a turn's tokens is said beside it and never added to it. A turn that was recorded with the whole total of its session, as the first turn after a session was loaded once was, counts with its own share.",
  dailyAverage:
    "The spend of the range divided by its calendar days, today included. For all time the days run from the day of the first turn.",
  scorerSpend:
    "The part of the spend that judge turns reported: the turns of scorers, apart from the turns of tasks' stages, edges and gates.",
  spendByWeek:
    "The spend by the week a turn returned in, weeks starting on Monday. The first week holds only its days inside the range, and the last one is still running.",
  spendByModel:
    "The spend by the model the turn's event names, or the one a later correction of the turn names (turn.corrected); the turns of stages and of judges together. A model with no reported cost shows what the runtime estimated, marked as an estimate.",
  reworkSpend:
    "Rework is how often the tasks that finished in the range were sent back, each counted as the task list counts it. Its cost is what the stage turns of those tasks reported in every visit of a stage after its first.",
  completedCost:
    "The cost every agent turn of a completed task reported, summed over the tasks completed in the range and divided by their number. A task counts in a range by the time of its last terminal event.",
  merged:
    "A completed task of the range counts as a merged pull request when a stage's accepted output said result: merged, which a factory's landing command writes once the change is on its target branch. The runtime asks no forge: a pull request merged with no such stage is not counted, and a pull request that was only opened is not either.",
  mergedCost:
    "The cost every agent turn of the merged tasks reported, divided by the number of merged tasks.",
  mergedPerThousand:
    "1,000 divided by the cost for each merged pull request. Where that cost is a lower bound, this is an upper bound.",
  agentHours:
    "The time of every agent turn of the merged tasks (durationMs, tool calls included, waiting at a gate not), divided by the number of merged tasks. A turn whose time was not recorded adds none.",
  agentTime:
    "The time of every agent turn that returned in the range (durationMs, tool calls included, waiting at a gate not), of tasks that finished and of tasks that did not, judge turns included: the same turns the spend counts. Turns that ran side by side each count in full. It is the agents' time, not an estimate of how long a person would have taken. A turn whose time was not recorded adds none and is counted apart. The days are the calendar days on which a turn returned; the completed tasks are those that ended in the range.",
  mergedByWeek:
    "The cost for each merged pull request by the week the task finished in. A week in which none merged has no value.",
  mergedByAutomation:
    "The cost for each merged pull request by the automation whose trigger started the task; a task a person or an agent started is under manual tasks.",
  mergedByWorker:
    "What the turns of each worker reported in the merged tasks, divided by the number of merged tasks; with it, the tasks finished in the range the worker had a turn in.",
  expensive:
    "The tasks that finished in the range with the highest reported cost, each with its pull request where one was delivered and the model that reported the most of its cost.",
} as const satisfies Record<string, string>;
