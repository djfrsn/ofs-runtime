/**
 * What `GET /api/inbox` says more than `InboxResponse` does (`inbox-history.ts`): who answered each
 * gate, in one word a page can draw, and how its task was started. Types only, so the control
 * room's page can name them without the server's code.
 */
import type {
  ActorView,
  AnsweredGateView,
  FactoryRefView,
  InboxResponse,
  TaskStartView,
  TaskStatus,
} from "../api-types.js";
import type { NearMatchView } from "./near-match-types.js";
import type { WaitingVersionView } from "./version-types.js";

/**
 * Who gave an answer. `person` only where the log says that a person did; an answer the log marks
 * as a script's, a test's or non-interactive is `script` whatever name it carries (decision 86),
 * `unconfirmed` is an answer with a name and no word on whether a person typed it, and
 * `unrecorded` one the log says nothing about.
 */
export type AnswererKind =
  | "person"
  | "delegate"
  | "script"
  | "runtime"
  | "agent"
  | "unconfirmed"
  | "unrecorded";

export interface AnswererView {
  kind: AnswererKind;
  /** The person's or the delegate's name, or what the log has as `by`; absent where it has none. */
  name?: string;
  /** The way in, where the answer's actor records it. */
  via?: ActorView["via"];
}

/**
 * Where an answer sent its task: `on`, or `back` to work. It is the runtime's own word, the
 * `kickback` of the edge it chose after the answer (`edge.chosen`): back is a stage the task
 * entered no later than the gate's own, or an answer the gate declares as a rework
 * (`x-ofs.rework`).
 */
export type AnswerDirection = "on" | "back";

/** An answered gate of the history: who answered, in one word, and how its task was started. */
export interface HistoryGateView extends AnsweredGateView {
  who: AnswererView;
  /** Absent for a task whose start the index does not hold. */
  startedBy?: TaskStartView;
  /** Absent in a list that is not the page asked for, and where the log has no edge after the answer. */
  direction?: AnswerDirection;
  /** Who started the task, as its `task.created` records them; absent where the log has none. */
  createdBy?: ActorView;
}

/** `InboxResponse`, with what the history has more. The totals are of what the query leaves. */
export interface InboxHistoryResponse extends InboxResponse {
  answered: HistoryGateView[];
  /** The name of every gate that was answered in the factories asked for, whatever else narrows. */
  answeredGates: string[];
  /** The automations that started a task with an answered gate there, in the same way. */
  answeredStarts: string[];
  /** The near matches that wait for an answer, oldest first; absent when there is none. */
  nearMatches?: WaitingNearMatchView[];
  /** The released versions that wait for a person, the oldest first; absent when there is none. */
  versions?: WaitingVersionView[];
}

/** A task whose near match waits for a person (docs/cli.md, "A near match"). */
export interface WaitingNearMatchView {
  factory: FactoryRefView;
  taskId: string;
  ticket?: string;
  name?: string;
  /** The name was made from the request: it stands in until the task has a title. */
  standIn?: true;
  taskTitle: string;
  status: TaskStatus;
  nearMatch: NearMatchView;
}
