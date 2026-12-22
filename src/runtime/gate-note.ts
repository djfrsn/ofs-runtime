/**
 * Notes on an open gate: who is looking at it and what they are doing (`ofs gate note`,
 * docs/cli.md). A note is **not** an answer and **not** a lock — `ofs answer` behaves on a noted
 * gate exactly as it does on any other, for anyone who may answer it.
 *
 * Who may write one follows who may answer, with two differences a note earns by not being an
 * answer (decision 392): the `answers` of a delegate's rule are not looked at, and a gate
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
import { noteView, type GateNote } from "../exec/gate-note.js";
import { delegateActor, personActor } from "./actor.js";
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
  storedLabels,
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

/**
 * What the command reports: the gate and **the note this command wrote**, not whatever stands on
 * the gate now. A note written and then replaced or withdrawn by someone else in the meantime is
 * still what this command did; the readers show the newest. `written` is absent for `--clear`.
 *
 * The task's ticket key is read from its log (403); nothing else is read again here — not the
 * gate, which a note does not change (`391`), and not the machine config, whose staleness limit the caller read *before* it wrote: a config file
 * being edited at that moment would otherwise fail a command whose note is already in the log,
 * and running it again would append a second note.
 */
function summaryOf(
  found: Found,
  written?: { note: GateNote; staleMinutes: number },
): GateSummary {
  const { entry, gate, store } = found;
  const now = store.now();
  const view =
    written === undefined
      ? undefined
      : noteView(written.note, now, () => written.staleMinutes);
  // The gate names its task's ticket key beside its id, as every other reader does (403).
  return gateSummary(entry, gate, now, storedLabels(store, gate.taskId), view);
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
 * its own that covers this gate (its `answers` are not looked at, 392).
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
  if (delegate === undefined) {
    input.actor = personActor(runtime, actor);
    return input;
  }
  const place = placeOf(found.entry, found.gate);
  input.delegate = delegate;
  input.actor = delegateActor(delegate);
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
  const input = noteInput(runtime, found, actor, action);
  // Read before the write: after it, nothing this command does may fail (see `summaryOf`).
  const staleMinutes = noteStaleMinutes(runtime);
  const note = writeGateNote(found.store, gateId, text, input);
  return summaryOf(found, { note, staleMinutes });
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
  return summaryOf(found);
}
