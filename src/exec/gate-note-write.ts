/**
 * The only functions that write the note of an open gate (`ofs gate note`, docs/cli.md). They
 * append `gate.noted` and `gate.note_cleared` and change nothing else: no gate row, no task
 * status, no position. A note never answers a gate and never keeps anyone from answering it.
 *
 * Like `gates.ts`, this module is out of reach of every agent-facing interface: `src/mcp` and
 * `src/runtime/api.ts` do not import it (a test checks the import graph), so only the CLI, through
 * `src/runtime/gate-note.ts`, can write a note. Reading one back is `gate-note.ts`.
 */
import { newEvent, type PayloadMap } from "./events.js";
import { gateNoteOf, type GateNote } from "./gate-note.js";
import {
  GATE_NOTE_TEXT_MAX,
  type GateNotePayloadMap,
} from "./gate-note-types.js";
import { openedContext } from "./gates.js";
import { TERMINAL_STATUSES, type GateRecord, type Store } from "./store.js";

/** A note that is refused, with the one sentence that says why. Exit code 2. */
export class GateNoteError extends Error {}

/** What the writer records besides the text: who wrote it, and under which rule. */
export interface GateNoteInput {
  /** The delegate that wrote it, when a delegate did (`--as`). */
  delegate?: string;
  /** The rule of the machine config that allowed that delegate, as declared. */
  rule?: GateNotePayloadMap["gate.noted"]["rule"];
  /** Where the note came from. Default `cli`. */
  channel?: string;
  /** Whether the command ran in an interactive terminal; recorded when known. */
  interactive?: boolean;
}

/** The gate, if it is open and its task still runs; otherwise the sentence that refuses the note. */
function openGate(store: Store, gateId: string, action: string): GateRecord {
  const gate = store.getGate(gateId);
  if (!gate)
    throw new GateNoteError(
      `refusing to ${action}: no gate ${gateId} in this factory.`,
    );
  if (gate.status !== "open")
    throw new GateNoteError(
      `refusing to ${action}: gate ${gateId} was already answered, and only an open gate takes a note.`,
    );
  const task = store.getTask(gate.taskId);
  if (!task || TERMINAL_STATUSES.includes(task.status))
    throw new GateNoteError(
      `refusing to ${action}: the task of gate ${gateId} is no longer running.`,
    );
  return gate;
}

/**
 * What a note may not hold: anything that is not one line of plain text. Every control character
 * (`\p{Cc}`: the line feed, the carriage return, the tab, the escape character and the next-line
 * character), the Unicode line and paragraph separators (U+2028, U+2029), and the bidirectional
 * overrides and isolates (U+202A to U+202E, U+2066 to U+2069).
 *
 * A note is printed as it was written, on the gate's own line in `ofs inbox` and `ofs show`: an
 * escape sequence or a direction override there would rewrite the display around it, and a
 * delegate's note must not be able to do that. Nothing else is taken out of the text.
 *
 * Built from a string, not written as a regular expression literal: U+2028 and U+2029 end a line
 * of source, so a literal that holds them is not one expression.
 */
const NOT_ONE_LINE = new RegExp(
  "[\\p{Cc}\\u2028\\u2029\\u202a-\\u202e\\u2066-\\u2069]",
  "u",
);

/**
 * The text as it is kept: one line, not empty, no longer than `GATE_NOTE_TEXT_MAX`. The line
 * check reads the text **as it was given**, before the spaces around it are taken off, so a text
 * that ends in a line break is refused and not quietly repaired: what a note may hold is a rule,
 * not a thing the runtime fixes.
 */
function validText(text: string, action: string): string {
  if (NOT_ONE_LINE.test(text))
    throw new GateNoteError(
      `refusing to ${action}: a note is one line of plain text, and this --text holds a line break or a control character.`,
    );
  const one = text.trim();
  if (one === "")
    throw new GateNoteError(
      `refusing to ${action}: --text is empty, and a note says what someone is doing.`,
    );
  // Characters, not the units JavaScript stores them in: an emoji is one character here, as it is
  // for the person who typed it, and a note of 200 of them is a note of 200 characters.
  const characters = [...one].length;
  if (characters > GATE_NOTE_TEXT_MAX)
    throw new GateNoteError(
      `refusing to ${action}: a note is at most ${GATE_NOTE_TEXT_MAX} characters, and this --text has ${characters}.`,
    );
  return one;
}

/** The fields of the note's events that say who wrote it; the two carry the same ones. */
function writerFields(
  gate: GateRecord,
  input: GateNoteInput,
): Omit<PayloadMap["gate.noted"], "text"> {
  const payload: Omit<PayloadMap["gate.noted"], "text"> = {
    gateId: gate.id,
    gate: gate.gate,
    by: input.delegate === undefined ? "human" : "delegate",
    channel: input.channel ?? "cli",
  };
  if (input.interactive !== undefined) payload.interactive = input.interactive;
  if (input.delegate !== undefined) payload.delegate = input.delegate;
  if (input.rule !== undefined) payload.rule = input.rule;
  return payload;
}

/**
 * Writes a note on an open gate, replacing the note it had for every reader (the log keeps both),
 * and returns the note as it was written. One transaction: a gate answered in the meantime takes
 * no note, and the note read back inside it is this write's own.
 */
export function writeGateNote(
  store: Store,
  gateId: string,
  text: string,
  input: GateNoteInput,
): GateNote {
  const action = `note gate ${gateId}`;
  const one = validText(text, action);
  return store.transaction(() => {
    const gate = openGate(store, gateId, action);
    store.append(
      gate.taskId,
      [newEvent("gate.noted", { ...writerFields(gate, input), text: one })],
      openedContext(store, gate),
    );
    const written = gateNoteOf(store, gate);
    if (written === undefined)
      throw new GateNoteError(
        `refusing to ${action}: the note was not written.`,
      );
    return written;
  });
}

/** Withdraws the note of an open gate. Refuses a gate that has none: nothing to withdraw. */
export function clearGateNote(
  store: Store,
  gateId: string,
  input: GateNoteInput,
): GateNote {
  const action = `clear the note of gate ${gateId}`;
  return store.transaction(() => {
    const gate = openGate(store, gateId, action);
    const note = gateNoteOf(store, gate);
    if (note === undefined)
      throw new GateNoteError(`refusing to ${action}: it has no note.`);
    store.append(
      gate.taskId,
      [
        newEvent("gate.note_cleared", {
          ...writerFields(gate, input),
          text: note.text,
        }),
      ],
      openedContext(store, gate),
    );
    return note;
  });
}
