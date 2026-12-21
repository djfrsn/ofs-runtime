/** The work of `ofs gate note`; `src/cli/commands/gate.ts` declares the command. */
import { answererText } from "../../exec/answerer.js";
import {
  clearNoteOfGate,
  noteGate,
  type GateNoteActor,
} from "../../runtime/gate-note.js";
import type { GateSummary } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { json, taskName, withRuntime } from "../shared.js";

/** Options of `ofs gate note`. */
export interface NoteOptions {
  text?: string;
  clear?: boolean;
  json?: boolean;
  /** `--as <delegate>`: note as a delegate this machine declares, not as a person. */
  as?: string;
}

/**
 * Writes or withdraws the note: as a person through the human channel (as `ofs answer` does), or
 * as the delegate `--as` names, which does not go through that channel
 * (`src/runtime/gate-note.ts`, docs/cli.md).
 */
function recordNote(
  context: CliContext,
  runtime: Runtime,
  gateId: string,
  opts: NoteOptions,
): GateSummary {
  const clearing = opts.clear === true;
  const actor: GateNoteActor = {
    interactive: context.options.interactive ?? process.stdin.isTTY === true,
  };
  if (opts.as === undefined) {
    // The terminal check of the human channel, with the same message as `ofs answer`.
    actor.interactive = humanTerminal(
      context,
      runtime,
      clearing ? "clear the note of a gate" : "note a gate",
    ).interactive;
  } else actor.delegate = opts.as;
  if (clearing) return clearNoteOfGate(runtime, gateId, actor);
  return noteGate(runtime, gateId, opts.text ?? "", actor);
}

/** What the command prints for a person: the gate, who noted it, and the text. */
function noteText(gate: GateSummary, cleared: boolean): string {
  const where = `gate ${gate.gate} (${gate.id}) of ${taskName(gate.taskId, gate.ticket)} in ${gate.factory.name}`;
  if (cleared || gate.note === undefined)
    return `withdrew the note on ${where}\n`;
  return `noted ${where} as ${answererText(gate.note.by, gate.note.delegate)}: ${gate.note.text}\n`;
}

/** A usage problem of the command itself, before the runtime is asked to write anything. */
function usage(context: CliContext, message: string): number {
  context.io.stderr(`error: ${message}\n`);
  return EXIT.usage;
}

export function gateNoteAction(
  context: CliContext,
  gateId: string,
  opts: NoteOptions,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, (runtime) => {
    if (opts.clear === true && opts.text !== undefined)
      return usage(
        context,
        "refusing to note a gate: --text and --clear ask for opposite things; pass one of them.",
      );
    if (opts.clear !== true && opts.text === undefined)
      return usage(
        context,
        "refusing to note a gate: --text is required (or --clear to withdraw the note the gate carries).",
      );
    const noted = recordNote(context, runtime, gateId, opts);
    if (opts.json) json(io, { gate: noted });
    else io.stdout(noteText(noted, opts.clear === true));
    return EXIT.ok;
  });
}
