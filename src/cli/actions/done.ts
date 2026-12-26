/** The work of `ofs done`; `src/cli/commands/done.ts` declares the command. */
import { InterventionError } from "../../exec/interventions.js";
import { chooseFactory } from "../../runtime/choose-factory.js";
import { answerVersionAsDelegate } from "../../runtime/delegate-commands.js";
import { answerVersion } from "../../runtime/human.js";
import type { Runtime } from "../../runtime/runtime.js";
import type {
  AnsweredVersion,
  VersionAnswer,
} from "../../runtime/version-answer.js";
import { versionView } from "../../runtime/version-view.js";
import { waitingVersions } from "../../runtime/versions.js";
import type { CliContext, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { asDelegateText, commandGiver } from "../human-terminal.js";
import { json, taskName, withRuntime } from "../shared.js";

export interface DoneFlags {
  /** `--wrong <task>=<text>`, any number of them. */
  wrong?: string[];
  factory?: string;
  /** `--as <delegate>`. */
  as?: string;
  json?: boolean;
}

const COMMAND = { name: "mark", action: "mark a version done" } as const;

/** `t-k3m9qa=The menu is empty`: the task, and what is wrong with it. */
function wrongOf(given: string): VersionAnswer["wrong"][number] {
  const at = given.indexOf("=");
  if (at < 1)
    throw new InterventionError(
      `--wrong ${JSON.stringify(given)} is not <task>=<what is wrong>`,
    );
  return { task: given.slice(0, at), note: given.slice(at + 1) };
}

export function doneAction(
  context: CliContext,
  version: string | undefined,
  flags: DoneFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const { wrong = [], factory, as } = flags;
    if (version === undefined) {
      if (wrong.length > 0)
        throw new InterventionError(
          "name the version: ofs done <version> --wrong <task>=<what is wrong>",
        );
      return list(runtime, io, flags);
    }
    const answer = { version, wrong: wrong.map(wrongOf) };
    const giver = {
      ...commandGiver(context, runtime, COMMAND, as),
      ...(factory !== undefined && { factory }),
    };
    const answered =
      giver.delegate === undefined
        ? await answerVersion(runtime, answer, giver)
        : await answerVersionAsDelegate(runtime, answer, giver);
    if (flags.json === true) json(io, answered);
    else print(io, answered, as);
    return EXIT.ok;
  });
}

function print(
  io: CliIO,
  { version, done, reopened, unchanged }: AnsweredVersion,
  delegate: string | undefined,
): void {
  if (unchanged) {
    io.stdout(`nothing of ${version} waits: nothing was recorded\n`);
    return;
  }
  io.stdout(
    `${version}: ${done.length} done, ${reopened.length} reopened${asDelegateText(delegate)}\n`,
  );
  if (done.length > 0) io.stdout(`  done: ${done.join(", ")}\n`);
  for (const { task, round, from } of reopened)
    io.stdout(
      `  ${taskName(task.id, task.ticket)} is open again: round ${round} begins at ${from}, on its next run (ofs resume ${task.id}, or a runner)\n`,
    );
}

/** What waits for a person, with what to try of each task. */
async function list(
  runtime: Runtime,
  io: CliIO,
  flags: DoneFlags,
): Promise<number> {
  const entry = await chooseFactory(runtime, flags.factory);
  const store = runtime.store(entry);
  const waiting = await waitingVersions(store, runtime.config().checkouts);
  const views = waiting.map((version) => versionView(store, version));
  if (flags.json === true) json(io, views);
  else if (views.length === 0)
    io.stdout(`no version of ${entry.name} waits to be marked done\n`);
  else
    for (const { version, state, tasks } of views) {
      io.stdout(
        `${version}${state === undefined ? "" : `  ${state}`}  ${tasks.length} ${tasks.length === 1 ? "task" : "tasks"}\n`,
      );
      for (const task of tasks)
        io.stdout(
          `  ${taskName(task.id, task.ticket, task.name)}${task.try === undefined ? "" : `: ${task.try}`}\n`,
        );
    }
  return EXIT.ok;
}
