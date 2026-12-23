/** The work of `ofs accept`; `src/cli/commands/accept.ts` declares the command. */
import { answererText, DELEGATE_BY } from "../../exec/answerer.js";
import {
  changeText,
  type AcceptedChange,
} from "../../runtime/accept-change.js";
import { delegateActor } from "../../runtime/actor.js";
import { chooseFactory } from "../../runtime/api.js";
import { acceptFactoryChangeAsDelegate } from "../../runtime/delegate-accept.js";
import {
  acceptFactoryChange,
  acceptFactoryChanges,
} from "../../runtime/human.js";
import type { Runtime } from "../../runtime/runtime.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { continueAfter } from "./answer.js";
import { humanTerminal } from "../human-terminal.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export interface AcceptFlags {
  all?: boolean;
  factory?: string;
  run: boolean;
  json?: boolean;
  /** `--as <delegate>`: accept as a delegate this machine declares, not as a person. */
  as?: string;
}

/** What is wrong with the arguments, or undefined. */
function usageProblem(
  taskId: string | undefined,
  opts: AcceptFlags,
): string | undefined {
  if ((taskId === undefined) === (opts.all !== true))
    return "ofs accept needs a task id or --all, not both";
  // `--factory` belongs to `--all`: with a task it would name a factory the task need not be
  // of, and a ticket key would then be looked up in two places at once (decision 403).
  if (taskId !== undefined && opts.factory !== undefined)
    return "ofs accept takes --factory only with --all; a task is named by its id, or by a ticket key of the factory the current directory chooses";
  if (taskId === undefined && opts.as !== undefined)
    return "ofs accept takes --as only with a task, not with --all; a delegate accepts one task at a time";
  return undefined;
}

/** The person at this terminal; refuses an agent and a terminal nobody sits at. */
const personAt = (context: CliContext, runtime: Runtime) =>
  humanTerminal(context, runtime, "accept a factory change");

/** Records the acceptance for one task: as the delegate `--as` names, else as a person. */
async function acceptOne(
  context: CliContext,
  runtime: Runtime,
  taskId: string,
  delegate: string | undefined,
): Promise<AcceptedChange> {
  const terminal =
    delegate === undefined ? personAt(context, runtime) : undefined;
  // A task id, or a ticket key of the factory the current directory chooses (403).
  const named = await taskIdOf(runtime, taskId, runtime);
  if (delegate === undefined)
    return acceptFactoryChange(runtime, named, terminal);
  const interactive =
    context.options.interactive ?? process.stdin.isTTY === true;
  return acceptFactoryChangeAsDelegate(runtime, named, {
    delegate,
    interactive,
  });
}

export function acceptAction(
  context: CliContext,
  taskId: string | undefined,
  opts: AcceptFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const problem = usageProblem(taskId, opts);
    if (problem !== undefined) {
      io.stderr(`error: ${problem}\n`);
      return EXIT.usage;
    }
    if (taskId === undefined) {
      const terminal = personAt(context, runtime);
      const factory = await chooseFactory(runtime, opts.factory);
      const accepted = await acceptFactoryChanges(runtime, factory, terminal);
      if (opts.json) json(io, { accepted });
      else {
        io.stdout(
          `${accepted.length} task${accepted.length === 1 ? "" : "s"} of ${factory.name} now run${accepted.length === 1 ? "s" : ""} under its files as they are\n`,
        );
        for (const a of accepted)
          io.stdout(
            `  ${a.task.id}${a.task.ticket === undefined ? "" : ` (ticket ${a.task.ticket})`}  ${a.task.status}  ${changeText(a)}\n`,
          );
        if (accepted.length > 0)
          io.stdout(
            "they continue on their next run (ofs resume <task>, or a runner)\n",
          );
      }
      return EXIT.ok;
    }
    const accepted = await acceptOne(context, runtime, taskId, opts.as);
    if (opts.json && !opts.run) {
      json(io, { accepted });
      return EXIT.ok;
    }
    // The task's own id, with its key beside it, also when a person named it by that key.
    const id = accepted.task.id;
    if (!opts.json)
      io.stdout(
        `${taskName(id, accepted.task.ticket)} in ${accepted.task.factory.name} runs under the factory's files as they are now (${changeText(accepted)})${opts.as === undefined ? "" : `, accepted by ${answererText(DELEGATE_BY, opts.as)}`}\n`,
      );
    return continueAfter(runtime, io, accepted.task, {
      run: opts.run,
      json: opts.json === true,
      actor: opts.as === undefined ? undefined : delegateActor(opts.as),
    });
  });
}
