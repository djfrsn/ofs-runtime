/** The work of `ofs say`; `src/cli/commands/say.ts` declares the command. */
import { sendMessageAsDelegate } from "../../runtime/delegate-commands.js";
import { sendMessage } from "../../runtime/human.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { asDelegateText, commandGiver } from "../human-terminal.js";
import { noTurnText } from "../message-text.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

const COMMAND = { name: "say", action: "write to a task" } as const;

export interface SayFlags {
  to?: string;
  /** `--after-turn`: hold the message until the worker's turn has ended. */
  afterTurn?: boolean;
  json?: boolean;
  /** `--as <delegate>`: write as a delegate this machine declares, not as a person. */
  as?: string;
}

export function sayAction(
  context: CliContext,
  taskId: string,
  words: string,
  opts: SayFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const giver = commandGiver(context, runtime, COMMAND, opts.as);
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const message: Parameters<typeof sendMessage>[2] = { text: words };
    if (opts.to !== undefined) message.to = opts.to;
    if (opts.afterTurn === true) message.way = "after-turn";
    const sent = await (giver.delegate === undefined
      ? sendMessage(runtime, named, message, giver)
      : sendMessageAsDelegate(runtime, named, message, giver));
    const { task } = sent;
    if (opts.json === true) {
      json(io, {
        id: sent.id,
        at: sent.at,
        task: task.id,
        to: sent.worker,
        sessionKey: sent.sessionKey,
        ...(sent.noTurnAhead && { noTurnAhead: true }),
      });
      return EXIT.ok;
    }
    const goes = sent.noTurnAhead
      ? `nobody will read it as things stand: ${noTurnText(sent.worker, task.id)}`
      : opts.afterTurn === true
        ? "it is held while a turn of that worker runs, and goes with its next prompt"
        : "it goes into a turn that runs now where the agent can take it, else with that worker's next prompt";
    io.stdout(
      `message logged for ${sent.worker} of ${taskName(task.id, task.ticket, task.name)} in ${task.factory.name}${asDelegateText(opts.as)}\n  ${goes}\n  see whether it was delivered: ofs show ${task.id}\n`,
    );
    return EXIT.ok;
  });
}
