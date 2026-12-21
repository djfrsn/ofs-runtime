/**
 * The note on an open gate: what a person, or a delegate of one, writes to say that they are
 * looking at the gate and what they are doing (`ofs gate note`, docs/cli.md). It is **not** an
 * answer and **not** a lock: it changes nothing about who may answer the gate, or when.
 *
 * This module holds the shape only — the two events and the limits of the text. Writing them is
 * `gate-note-write.ts` (the CLI only, as for a delegate's answer), reading them back
 * `gate-note.ts` (every reader).
 */
import type { DelegateRulePayload } from "./event-payloads.js";

/** The longest note text that is kept, in characters. A note is one line for one reader. */
export const GATE_NOTE_TEXT_MAX = 200;

/** How old a note may be before every reader shows it as stale, when the machine sets no other. */
export const DEFAULT_NOTE_STALE_MINUTES = 30;

/**
 * The note of a gate as the log holds it: who wrote it, what they said and when. Here, and not in
 * `gate-note.ts`, because the replay of a task's log (`rebuild.ts`) carries it too and that module
 * must reach no part of the state store.
 */
export interface GateNote {
  /** `human` for a person, `delegate` for a delegate of one. */
  by: string;
  /** The delegate that wrote it, when `by` is `delegate`. */
  delegate?: string;
  text: string;
  /** When it was written (the time of its `gate.noted` event). */
  at: string;
}

/** Who wrote a note, and under which rule when a delegate did. */
interface GateNoteWriter {
  gateId: string;
  gate: string;
  /** `human` for a person, `delegate` for a delegate of one (docs/cli.md). */
  by: string;
  /** The delegate that wrote it, when `by` is `delegate`. */
  delegate?: string;
  /** The rule of the machine config that allowed that delegate, as declared. */
  rule?: DelegateRulePayload;
  channel: string;
  interactive?: boolean;
}

/**
 * The events of a gate's note. They hold no task back: the only place the executor meets them is
 * the replay of the whole log it makes before a task leaves a gate (`verifyGateAnswer`, decision
 * 254), which folds them like any other event and lets the task go on (docs/events.md).
 */
export interface GateNotePayloadMap {
  /** A note was written on an open gate; it replaces any note the gate had. */
  "gate.noted": GateNoteWriter & { text: string };
  /** The note of an open gate was withdrawn (`ofs gate note <gate> --clear`). */
  "gate.note_cleared": GateNoteWriter & {
    /** The text of the note that was withdrawn, as it was written. */
    text: string;
  };
}
