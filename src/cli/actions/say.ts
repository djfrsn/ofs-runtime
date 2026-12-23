/** The work of `ofs say`; `src/cli/commands/say.ts` declares the command. */
import { sendMessage } from "../../runtime/human.js";
import type { CliContext } from "../context.js";
import { EXIT } from "../exit.js";
import { humanTerminal } from "../human-terminal.js";
import { json, taskName, withRuntime } from "../shared.js";
import { taskIdOf } from "../task-ref.js";

export interface SayFlags {
  to?: string;
  json?: boolean;
}

export function sayAction(
  context: CliContext,
  taskId: string,
  words: string,
  opts: SayFlags,
): Promise<void> {
  const { io } = context;
  return withRuntime(context, async (runtime) => {
    const terminal = humanTerminal(context, runtime, "write to a task");
    // A task id, or a ticket key of the factory the current directory chooses (403).
    const named = await taskIdOf(runtime, taskId, runtime);
    const message: Parameters<typeof sendMessage>[2] = { text: words };
    if (opts.to !== undefined) message.to = opts.to;
    const sent = await sendMessage(runtime, named, message, terminal);
    const { task } = sent;
    if (opts.json === true) {
      json(io, {
        id: sent.id,
        at: sent.at,
        task: task.id,
        to: sent.worker,
        sessionKey: sent.sessionKey,
      });
      return EXIT.ok;
    }
    io.stdout(
      `message logged for ${sent.worker} of ${taskName(task.id, task.ticket, task.name)} in ${task.factory.name}\n  it goes with that worker's next prompt; a turn that runs now ends first\n  see whether it was delivered: ofs show ${task.id}\n`,
    );
    return EXIT.ok;
  });
}
