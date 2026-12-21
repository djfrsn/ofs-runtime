/**
 * Reading the note of an open gate back from the log (`ofs gate note`, docs/cli.md).
 *
 * The note is kept in the log and nowhere else: there is no column and no cache of it, so every
 * reader folds the few event types below and the state store holds nothing about a note that
 * could disagree with the log (decision D-note-1). The newest `gate.noted` of a gate is the note
 * readers show; `gate.note_cleared` withdraws it and `gate.answered` ends it, so an answered gate
 * shows none while the log keeps every note it ever had.
 *
 * **Staleness is computed here, when the note is read**, from the event's own time and the
 * reader's clock. It is never written to the log or to the store, so the same note is fresh for a
 * reader a minute later and stale for one an hour later, with nothing to migrate or repair.
 *
 * Nothing here writes: `gate-note-write.ts` does, and only the CLI reaches that module.
 */
import { answererText } from "./answerer.js";
import type { EventOf, OfsEvent } from "./events.js";
import {
  DEFAULT_NOTE_STALE_MINUTES,
  type GateNote,
} from "./gate-note-types.js";
import type { GateRecord, Store } from "./store.js";

// The shape of a note is in `gate-note-types.ts`, which the replay of a log also reads; every
// importer of this module takes it from here.
export type { GateNote } from "./gate-note-types.js";

/** The event types a note is folded from, in log order. */
const GATE_NOTE_LOG_TYPES = [
  "gate.noted",
  "gate.note_cleared",
  "gate.answered",
] as const;

type GateNoteEvent = EventOf<(typeof GATE_NOTE_LOG_TYPES)[number]>;

/** The gate a note is read for: its id and the task whose log holds it. */
type NotedGate = Pick<GateRecord, "id" | "taskId">;

/** A gate's note as a reader shows it: the note, its age by that reader's clock, and whether it is stale. */
export interface GateNoteView extends GateNote {
  /** How long ago it was written, by the reader's clock (never negative). */
  ageSeconds: number;
  /** True when it is older than the machine's `gateNotes.staleMinutes` (docs/config.md). */
  stale: boolean;
  /**
   * The limit `stale` was decided against, in seconds (`gateNotes.staleMinutes`). A reader that
   * keeps the record and shows it later — the control room's page, which reloads on events and
   * sees none while a gate sits idle — decides staleness again from `at` and its own clock
   * instead of showing this answer's `stale` for as long as the page is open.
   */
  staleAfterSeconds: number;
}

/** The note that stands after these events, or nothing: the last `gate.noted` nothing ended. */
function standingNote(
  events: readonly GateNoteEvent[],
  gateId: string,
): GateNote | undefined {
  let note: GateNote | undefined;
  for (const event of events) {
    if (event.payload.gateId !== gateId) continue;
    if (event.type === "gate.noted") {
      note = { by: event.payload.by, text: event.payload.text, at: event.time };
      if (event.payload.delegate !== undefined)
        note.delegate = event.payload.delegate;
    } else {
      // A withdrawal, or the answer that ends the note for every reader.
      note = undefined;
    }
  }
  return note;
}

/** The note that stands on a gate, read from its task's log. */
export function gateNoteOf(
  store: Store,
  gate: NotedGate,
): GateNote | undefined {
  return standingNote(
    store.eventsOf(gate.taskId, GATE_NOTE_LOG_TYPES),
    gate.id,
  );
}

/**
 * How long a note stays fresh on this machine, asked for only when a gate carries one. A reader
 * passes a function because the limit comes from the machine config, which the `Runtime` reads
 * from disk each time: a gate with no note then costs nothing but the one query above.
 */
export type StaleMinutes = () => number;

/**
 * One note as a reader shows it: its age and staleness by that reader's clock (`now` in ms).
 * Staleness is decided on the elapsed milliseconds, not on the rounded age a reader prints, so a
 * note is stale only once it is **older** than the limit (at the limit exactly it is still fresh).
 */
export function noteView(
  note: GateNote,
  now: number,
  staleMinutes?: StaleMinutes,
): GateNoteView {
  const elapsed = Math.max(0, now - Date.parse(note.at));
  const limit = staleMinutes?.() ?? DEFAULT_NOTE_STALE_MINUTES;
  return {
    ...note,
    ageSeconds: Math.round(elapsed / 1000),
    stale: elapsed > limit * 60_000,
    staleAfterSeconds: limit * 60,
  };
}

/** The note a reader shows for a gate: read from the log, aged by the reader's clock (`now` in ms). */
export function gateNoteView(
  store: Store,
  gate: NotedGate,
  now: number,
  staleMinutes?: StaleMinutes,
): GateNoteView | undefined {
  const note = gateNoteOf(store, gate);
  return note === undefined ? undefined : noteView(note, now, staleMinutes);
}

/** The two note events as `ofs log` prints them. */
export function describeGateNoteEvent(e: OfsEvent): string | undefined {
  if (e.type === "gate.noted")
    return `gate ${e.payload.gate} noted by ${answererText(e.payload.by, e.payload.delegate)} via ${e.payload.channel}: ${JSON.stringify(e.payload.text)}`;
  if (e.type === "gate.note_cleared")
    return `gate ${e.payload.gate} note withdrawn by ${answererText(e.payload.by, e.payload.delegate)} via ${e.payload.channel}`;
  return undefined;
}
