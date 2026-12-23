/**
 * What `GET /api/inbox` says more than `InboxResponse` does (`inbox-history.ts`): who answered each
 * gate, in one word a page can draw, and how its task was started. Types only, so the control
 * room's page can name them without the server's code.
 */
import type {
  ActorView,
  AnsweredGateView,
  InboxResponse,
  TaskStartView,
} from "../api-types.js";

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

/** An answered gate of the history: who answered, in one word, and how its task was started. */
export interface HistoryGateView extends AnsweredGateView {
  who: AnswererView;
  /** Absent for a task whose start the index does not hold. */
  startedBy?: TaskStartView;
}

/** `InboxResponse`, with what the history has more. The totals are of what the query leaves. */
export interface InboxHistoryResponse extends InboxResponse {
  answered: HistoryGateView[];
  /** The name of every gate that was answered in the factories asked for, whatever else narrows. */
  answeredGates: string[];
  /** The automations that started a task with an answered gate there, in the same way. */
  answeredStarts: string[];
}
