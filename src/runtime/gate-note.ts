/**
 * Notes on an open gate: who is looking at it and what they are doing (`ofs gate note`,
 * docs/cli.md). A note is **not** an answer and **not** a lock — `ofs answer` behaves on a noted
 * gate exactly as it does on any other, for anyone who may answer it.
 *
 * Who may write one follows who may answer, with two differences a note earns by not being an
 * answer (decision D-note-2): the `answers` of a delegate's rule are not looked at, and a gate
 * that declares `x-ofs.answeredBy: person` still takes a delegate's note. What is the same: a
 * person goes through the human channel (`human.ts`), a delegate must be declared by this machine
 * with a rule that covers this gate, and a delegate is refused inside an agent session the
 * runtime itself started.
 *
 * Only the CLI imports this module: neither `api.ts` nor `src/mcp` reaches it (a test checks the
 * import graph), so no agent-facing interface can write a note either.
 */
import { clearGateNote, writeGateNote } from "../exec/gate-note-write.js";
import type { GateNoteInput } from "../exec/gate-note-write.js";
import { gateNoteView } from "../exec/gate-note.js";
import {
  coveringRuleOf,
  placeOf,
  refuseInsideAgentSession,
  ruleRecord,
} from "./delegate.js";
import { assertHuman } from "./human.js";
import {
  gateSummary,
  locateGate,
  noteStaleMinutes,
  type GateSummary,
} from "./records.js";
import type { Runtime } from "./runtime.js";

/** Who writes the note: a person (no delegate) or a delegate this machine declares. */
export interface GateNoteActor {
  /** `--as <delegate>`: write as a delegate, not as a person. */
  delegate?: string;
  /** Where from. Default `cli`. */
  channel?: string;
  /** Whether the command ran in an interactive terminal; recorded in the event. */
  interactive?: boolean;
}

/** The gate a note is written on, looked up once. */
type Found = ReturnType<typeof locateGate>;

/** A note written or withdrawn: the gate as every reader now shows it. */
function summaryOf(runtime: Runtime, found: Found): GateSummary {
  const { entry, gate, store } = found;
  // The row is as it was: a note writes no row (D-note-1), so only the log is read again here.
  const now = store.now();
  return gateSummary(
    entry,
    gate,
    now,
    gateNoteView(store, gate, now, () => noteStaleMinutes(runtime)),
  );
}

/**
 * The check that does not depend on the gate, made before it is looked up: a person must be at
 * their own terminal, and a worker of a task never notes a gate, delegate or not.
 */
function guardChannel(
  runtime: Runtime,
  actor: GateNoteActor,
  action: string,
): void {
  if (actor.delegate === undefined) {
    assertHuman(runtime, action);
    return;
  }
  refuseInsideAgentSession(
    runtime,
    actor.delegate,
    action,
    "a worker of a task never notes a gate",
  );
}

/**
 * What the event records of the writer, once the gate is known: a delegate also needs a rule of
 * its own that covers this gate (its `answers` are not looked at, D-note-2).
 */
function noteInput(
  runtime: Runtime,
  found: Found,
  actor: GateNoteActor,
  action: string,
): GateNoteInput {
  const input: GateNoteInput = { channel: actor.channel ?? "cli" };
  if (actor.interactive !== undefined) input.interactive = actor.interactive;
  const { delegate } = actor;
  if (delegate === undefined) return input;
  const place = placeOf(found.entry, found.gate);
  input.delegate = delegate;
  input.rule = ruleRecord(coveringRuleOf(runtime, place, delegate, action));
  return input;
}

/** Writes the note of an open gate. It replaces the note the gate had; the log keeps both. */
export function noteGate(
  runtime: Runtime,
  gateId: string,
  text: string,
  actor: GateNoteActor = {},
): GateSummary {
  const action = "note a gate";
  guardChannel(runtime, actor, action);
  const found = locateGate(runtime, gateId);
  writeGateNote(
    found.store,
    gateId,
    text,
    noteInput(runtime, found, actor, action),
  );
  return summaryOf(runtime, found);
}

/** Withdraws the note of an open gate (`--clear`). Refuses a gate that carries none. */
export function clearNoteOfGate(
  runtime: Runtime,
  gateId: string,
  actor: GateNoteActor = {},
): GateSummary {
  const action = "clear the note of a gate";
  guardChannel(runtime, actor, action);
  const found = locateGate(runtime, gateId);
  clearGateNote(found.store, gateId, noteInput(runtime, found, actor, action));
  return summaryOf(runtime, found);
}
