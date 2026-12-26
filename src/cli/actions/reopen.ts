/** The work of `ofs reopen`; `src/cli/commands/reopen.ts` declares the command. */
import { delegateActor } from "../../runtime/actor.js";
import { reopenTaskAsDelegate } from "../../runtime/delegate-commands.js";
import { reopenTask } from "../../runtime/human.js";
import type { Reopening } from "../../exec/reopen-plan.js";
import type { CliContext } from "../context.js";
import { asDelegateText, commandGiver } from "../human-terminal.js";
import { EXIT } from "../exit.js";
import { taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";
import { continueAfter } from "./answer.js";

const COMMAND = { name: "reopen", action: "reopen a task" } as const;

export interface ReopenFlags {
  /** `--note <text>`: why. */
  note: string;
  from?: string;
  /** `--to <worker>`: begin at the stage this worker had last. */
  to?: string;
  check?: string;
  link?: string;
  run: boolean;
  json?: boolean;
  /** `--as <delegate>`: reopen as a delegate this machine declares, not as a person. */
  as?: string;
}

/** What is wrong with the options, or undefined. */
function usageProblem({ from, to, check, link }: ReopenFlags) {
  if (from !== undefined && to !== undefined)
    return "ofs reopen takes --from or --to, not both: each says where to begin";
  if (link !== undefined && check === undefined)
    return "ofs reopen takes --link only with --check, the check that failed";
  return undefined;
}

function reopeningOf({ note, from, to, check, link }: ReopenFlags) {
  const out: Reopening = { reason: note };
  if (from !== undefined) out.from = from;
  if (to !== undefined) out.worker = to;
  if (check !== undefined)
    out.check = { name: check, ...(link !== undefined && { url: link }) };
  return out;
}

export function reopenAction(
  context: CliContext,
  taskId: string,
  opts: ReopenFlags,
): Promise<void> {
  return withRuntime(context, async (runtime) => {
    const problem = usageProblem(opts);
    if (problem !== undefined) {
      context.io.stderr(`error: ${problem}\n`);
      return EXIT.usage;
    }
    const reopening = reopeningOf(opts);
    const giver = commandGiver(context, runtime, COMMAND, opts.as);
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const { task, round, from, again, branch } =
      giver.delegate === undefined
        ? await reopenTask(runtime, named, reopening, giver)
        : await reopenTaskAsDelegate(runtime, named, reopening, giver);
    if (!opts.json)
      context.io.stdout(
        `${taskName(task.id, task.ticket)} in ${task.factory.name} is open again${asDelegateText(opts.as)}: round ${round} begins at ${from}${branch === undefined ? "" : ` on the new branch ${branch}`}; these run again: ${again.join(", ")}\n`,
      );
    return continueAfter(runtime, context.io, task, {
      run: opts.run,
      json: opts.json === true,
      actor: opts.as === undefined ? undefined : delegateActor(opts.as),
    });
  });
}
