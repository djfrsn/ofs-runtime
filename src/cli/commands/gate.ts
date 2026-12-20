import { answererText } from "../../exec/answerer.js";
import {
  clearNoteOfGate,
  noteGate,
  type GateNoteActor,
} from "../../runtime/gate-note.js";
import type { GateSummary } from "../../runtime/records.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliCommand, CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal, json, withRuntime } from "../shared.js";

/** Options of `ofs gate note`. */
interface NoteOptions {
  text?: string;
  clear?: boolean;
  json?: boolean;
  /** `--as <delegate>`: note as a delegate this machine declares, not as a person. */
  as?: string;
}

/** A usage problem of the command itself, before the runtime is asked to write anything. */
function usage(context: CliContext, message: string): number {
  context.io.stderr(`${message}\n`);
  return EXIT.usage;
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
  const interactive =
    context.options.interactive ?? process.stdin.isTTY === true;
  const actor: GateNoteActor = { interactive };
  if (opts.as === undefined)
    // The terminal check of the human channel, with the same message as `ofs answer`.
    actor.interactive = humanTerminal(
      context,
      runtime,
      opts.clear === true ? "clear the note of a gate" : "note a gate",
    ).interactive;
  else actor.delegate = opts.as;
  if (opts.clear === true) return clearNoteOfGate(runtime, gateId, actor);
  return noteGate(runtime, gateId, opts.text ?? "", actor);
}

/** What the command prints for a person: the gate, who noted it, and the text. */
function noteText(gate: GateSummary, cleared: boolean): string {
  const where = `gate ${gate.gate} (${gate.id}) of task ${gate.taskId} in ${gate.factory.name}`;
  if (cleared || gate.note === undefined)
    return `withdrew the note on ${where}\n`;
  return `noted ${where} as ${answererText(gate.note.by, gate.note.delegate)}: ${gate.note.text}\n`;
}

/**
 * `ofs gate note <gate> --text "<text>" [--as <delegate>] [--json]`,
 * `ofs gate note <gate> --clear [--as <delegate>] [--json]`.
 */
export const gateCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    const gate = program
      .command("gate")
      .description("Act on one gate without answering it");

    gate
      .command("note")
      .description(
        "Say on an open gate that you are looking at it and what you are doing (it answers nothing and stops nobody from answering)",
      )
      .argument("<gate-id>", "the gate id, as ofs inbox shows it")
      .option("--text <text>", "what you are doing, one line")
      .option("--clear", "withdraw the note the gate carries now")
      .option(
        "--as <delegate>",
        "note as a delegate this machine declares (docs/cli.md), not as a person",
      )
      .option("--json", "print the gate as JSON")
      .action((gateId: string, opts: NoteOptions) =>
        withRuntime(context, (runtime) => {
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
        }),
      );
  },
};
