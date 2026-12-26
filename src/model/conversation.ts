/**
 * What is kept of a turn beside its prompt and reply: each call's input and what came back, the
 * agent's thinking and its to-do list, in the order they happened (docs/harness.md, "What came
 * back"). The contents are in a file of the turn outside the log, which the runtime removes after
 * the factory's number of days; an entry says where in it each one is, and holds none of it.
 */

/** What came back from a call, as far as the agent's data says it. */
export type ResultKind =
  /** A change to files: a JSON list of `{ path, oldText, newText }`; cut like any text when it is large (`left`), and then no JSON. */
  | "change"
  /** The text of a file. */
  | "file"
  | "picture"
  /** What a command wrote. */
  | "output"
  /** What a search found. */
  | "matches"
  /** A JSON list of records. */
  | "list"
  /** One JSON record. */
  | "record"
  | "text"
  | "nothing";

/** Why a content is not there, and the words for it. */
export const NOT_KEPT = {
  "secret-file": "Not kept: it is the content of a secret file.",
  "too-large": "Not kept: the picture is larger than 2 MB.",
  "not-written": "Not kept: it could not be written to disk.",
  expired: "Not kept any more: results are removed after some days.",
  "not-completed":
    "Not kept: the turn did not complete, and results are recorded when it does.",
  "not-recorded":
    "Not kept: nothing was recorded. The turn ran before results were kept, is of a kind that records none, or its agent's driver records none.",
} as const satisfies Record<string, string>;

export type NotKept = keyof typeof NOT_KEPT;

/** Where a content is in the file of its turn. */
export interface KeptPlace {
  at: number;
  bytes: number;
}

/** One content: an input, a result or a part of one, a thought, a to-do list. */
export interface Kept {
  /** Its number in the turn: what it is asked for by. */
  id: number;
  /** Its size in bytes as it came, with secrets already replaced. */
  size: number;
  /** Absent where it is not kept, and `notKept` says why. */
  place?: KeptPlace;
  notKept?: NotKept;
  /** How many bytes of a large text were left out; the text says where. */
  left?: number;
  /** Of a picture. */
  mime?: string;
}

export interface CallResult {
  kind: ResultKind;
  /** Of a command, when the agent said it. */
  exitCode?: number;
  /** Usually one; a tool may answer with a text and pictures. Empty for `nothing`. */
  parts: Kept[];
}

/** A file a call named: relative to the task's workspace when it is in it. */
interface CallLocation {
  path: string;
  line?: number;
}

interface EntryBase {
  /** When it was first heard of, ISO 8601. */
  at: string;
  /** The call (its `n`) that started the helper agent this is of, when the agent says so. */
  of?: number;
}

export type ConversationEntry = EntryBase &
  (
    | {
        type: "call";
        /** Its place among the calls of the turn, from 1. */
        n: number;
        input?: Kept;
        locations?: CallLocation[];
        result: CallResult;
      }
    | {
        /** `at` is when the agent had nothing else under way, or else its first words. */
        type: "thinking";
        text: Kept;
        /** When it went on to something else; absent in turns stored before it was recorded. */
        endedAt?: string;
        /** The agent sends a summary of its thinking, and not the text of it. */
        summary?: true;
      }
    /** The whole list after a change: a JSON list of `{ content, status, priority }`. */
    | { type: "todo"; list: Kept }
  );

/** A thought of a running turn, as far as a reader may see it. */
export interface LiveThought {
  /** How many calls the turn had when it began: its place among them. */
  after: number;
  of?: number;
  at: string;
  /** Absent for the one under way. */
  endedAt?: string;
  /** Its newest words; empty before the first. */
  text: string;
  summary?: true;
}

/** What a reader of a running turn sees beside its calls (docs/harness.md, "While a turn runs"). */
export interface NewestOfTurn {
  /** What the calls that have not ended wrote last, by their place among the calls, from 1. */
  output: ReadonlyMap<number, string>;
  /** The newest thoughts, oldest first. */
  thoughts: readonly LiveThought[];
}

/** Where a driver puts the contents of a turn while it runs. */
export interface ResultSink {
  /** Undefined when it could not be written. Never throws. */
  put(content: Uint8Array): KeptPlace | undefined;
  /** Overwrites a content that is not to be kept after all. Never throws. */
  blank(place: KeptPlace): void;
}

/** What `turn.completed` says of it. */
export interface ConversationSummary {
  /** How many entries the record has. */
  entries: number;
  /** How many results of each kind came back. */
  results: Partial<Record<ResultKind, number>>;
  /** The size of the turn's file, in bytes. */
  bytes: number;
  /** The file's name in the factory's `results` folder. */
  file: string;
}
