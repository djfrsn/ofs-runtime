/** The work of `ofs mark`; `src/cli/commands/mark.ts` declares the command. */
import { InterventionError } from "../../exec/interventions.js";
import { markText } from "../../exec/states-text.js";
import { chooseFactory } from "../../runtime/choose-factory.js";
import { giveMark, type GivenMark } from "../../runtime/mark.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { json, withRuntime } from "../shared.js";

export interface MarkFlags {
  commit?: string;
  task?: string[];
  link?: string;
  /** `--note <text>`: why. */
  note?: string;
  factory?: string;
  /** `--as <delegate>`. */
  as?: string;
  json?: boolean;
}

/** How many of the things said of commits the list shows. */
const LISTED = 20;

export function markAction(
  context: CliContext,
  mark: string | undefined,
  result: string | undefined,
  flags: MarkFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    if (mark === undefined) return list(runtime, io, flags);
    const { commit, task: tasks = [], link, note, as: delegate } = flags;
    if (result === undefined || commit === undefined)
      throw new InterventionError(
        "say what is green or red, and for which commit: ofs mark <mark> <green|red> --commit <sha>",
      );
    const interactive =
      context.options.interactive ?? process.stdin.isTTY === true;
    const given = await giveMark(
      runtime,
      { mark, result, commit, tasks, link, reason: note },
      {
        interactive,
        ...(delegate !== undefined && { delegate }),
        assertPerson: (action) => {
          humanTerminal(context, runtime, action, "mark");
        },
      },
      flags.factory,
    );
    if (flags.json === true) json(io, given);
    else print(io, given);
    return EXIT.ok;
  });
}

function print(io: CliIO, { said, unchanged, unknown }: GivenMark): void {
  const to =
    said.tasks.length > 0
      ? `given to ${said.tasks.join(", ")}`
      : unchanged
        ? "said before, and no task lacks it: nothing was recorded"
        : "recorded for the commit, on no task";
  io.stdout(`${markText(said)}\n  ${to}\n`);
  if (unknown.length > 0)
    io.stdout(
      `  passed over, no landed commit of theirs is known here: ${unknown.join(", ")}\n`,
    );
}

/** What was said of commits last, the newest first. */
async function list(
  runtime: Runtime,
  io: CliIO,
  flags: MarkFlags,
): Promise<number> {
  const entry = await chooseFactory(runtime, flags.factory);
  const said = runtime.store(entry).commitMarks.last(LISTED);
  if (flags.json === true) json(io, said);
  else if (said.length === 0)
    io.stdout(`no marks were given in ${entry.name}\n`);
  else
    for (const one of said)
      io.stdout(
        `${one.at}  ${markText(one)}; ${one.tasks.length === 0 ? "on no task" : `on ${one.tasks.join(", ")}`}\n`,
      );
  return EXIT.ok;
}
