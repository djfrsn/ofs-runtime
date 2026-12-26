/**
 * The answer of `GET /api/task/<id>/visit/<n>/conversation` (`conversation.ts`): the turns of a
 * visit, or with `?worker=<place>` those of one of its workers, or with `all` for `<n>` of the task, each with what its calls were given and what came
 * back, the thinking and the to-do list, in the order they happened. Every content is a reference:
 * `GET /api/task/<id>/conversation/<event>/<content>` gives it.
 */
import type { NotKept, ResultKind } from "../../../model/conversation.js";
import type { TurnCallView, TurnView } from "./visit-types.js";

/** Why a content cannot be had, as a word and in words. */
export interface NotKeptView {
  why: NotKept;
  text: string;
}

export interface ContentView {
  /** What it is asked for by, together with the turn's `event`. */
  id: number;
  /** Its size in bytes as it came. */
  size: number;
  /** How many of them were left out of the middle of a large text, which says where. */
  left?: number;
  /** Of a picture. */
  mime?: string;
  notKept?: NotKeptView;
}

interface ResultView {
  kind: ResultKind;
  /** Of a command, when the agent said it. */
  exitCode?: number;
  /** None for `nothing`. */
  parts: ContentView[];
}

interface EntryBase {
  at?: string;
  /** The call (`n`) that started the helper agent this is of. */
  of?: number;
}

export type ConversationEntryView = EntryBase &
  (
    | {
        type: "call";
        /** Its place among the calls of the turn, from 1. */
        n: number;
        /** As the activity lists it; absent only when the store has no record of the call. */
        call?: TurnCallView;
        input?: ContentView;
        /** The files it named; one outside the task's workspace has no path here. */
        locations?: { path: string; line?: number }[];
        /** Absent when nothing was recorded for the turn, or the turn is running. */
        result?: ResultView;
      }
    | {
        type: "thinking";
        /** Of a turn that has ended; of one that runs the words are in `newest`. */
        text?: ContentView;
        /** The newest words of it, empty before the first. */
        newest?: string;
        /** When the agent went on to something else; absent while it thinks, and where it was not recorded. */
        endedAt?: string;
        /** The agent sent a summary of its thinking. */
        summary?: true;
      }
    /** The whole list after a change: a JSON list of `{ content, status, priority }`. */
    | { type: "todo"; list: ContentView }
  );

export interface ConversationTurnView {
  /** Its `n` is its place in the visit, also where only the turns of one worker are given. */
  turn: TurnView;
  /**
   * Whose turn it is, of a visit in which several worked: the worker's place in the visit's
   * `workers`, from 1. Absent for a visit with one, and for a turn that is of none of them.
   */
  worker?: number;
  /** The `turn.completed` its contents are asked for by; absent while it runs, and for one that did not complete. */
  event?: string;
  /** No result of the turn can be had: it did not complete, none was recorded, or they were removed since. */
  notKept?: NotKeptView;
  entries: ConversationEntryView[];
}

export interface ConversationResponse {
  turns: ConversationTurnView[];
}
