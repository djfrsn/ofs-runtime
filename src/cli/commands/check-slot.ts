/**
 * `ofs check-slot [--queue <name>] -- <command>…`: runs a heavy command when this machine has a
 * free slot of its queue, holding that slot until the command ends. The same queue the runtime's
 * own checks wait in, so an agent's own test run, a person's verification run at a merge and a
 * stage's `npm run check` never pile up on one machine (docs/execution.md).
 */
import { spawn } from "node:child_process";
import {
  DEFAULT_QUEUE,
  NO_QUEUE,
  QUEUE_NAME,
  type QueueWait,
} from "../../exec/queue-types.js";
import type { CliCommand, CliIO } from "../context.js";
import { EXIT } from "../exit.js";
import { withRuntime } from "../shared.js";

/** The exit code of a command its own machine killed with a signal, as a shell reports it. */
const SIGNAL_BASE = 128;

/** A word as this machine's shell reads it again, quoted only when it has to be. */
function shellWord(word: string): string {
  if (/^[\w./:=-]+$/.test(word)) return word;
  return process.platform === "win32"
    ? `"${word.replace(/"/g, '""')}"`
    : `'${word.replace(/'/g, `'\\''`)}'`;
}

/** What a waiting command says on standard error, once. */
function waitingLine(wait: QueueWait, command: string): string {
  const held =
    wait.longHold === undefined
      ? ""
      : `; one slot has been held for ${Math.round(wait.longHold.heldMs / 60_000)} min by ${wait.longHold.label}`;
  return `waiting for a slot of the ${wait.queue} queue for \`${command}\` (${wait.ahead} ahead, ${wait.limit} at a time)${held}\n`;
}

/**
 * Runs the command through this machine's shell, with this process's own standard input, output
 * and error, so it behaves as if it had been run directly. Returns its exit code.
 */
function runCommand(command: string, io: CliIO): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(command, { shell: true, stdio: "inherit" });
    let settled = false;
    const finish = (code: number) => {
      if (settled) return;
      settled = true;
      resolve(code);
    };
    child.on("error", (error) => {
      io.stderr(`error: the command could not be started: ${error.message}\n`);
      finish(EXIT.failed);
    });
    child.on("close", (code, signal) => {
      if (signal !== null) {
        io.stderr(`the command was ended by ${signal}\n`);
        finish(SIGNAL_BASE + 1);
        return;
      }
      finish(code ?? EXIT.failed);
    });
  });
}

export const checkSlotCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("check-slot")
      .description(
        "Run a heavy command when this machine has a free slot of its queue (ofs check-slot -- npm run check)",
      )
      .option(
        "--queue <name>",
        `the queue to take a slot of (default ${DEFAULT_QUEUE})`,
      )
      .argument("[command...]", "the command to run, after --")
      .action((words: string[], opts: { queue?: string }) =>
        withRuntime(context, async (runtime) => {
          const queue = opts.queue ?? DEFAULT_QUEUE;
          if (words.length === 0) {
            io.stderr(
              "error: no command: write it after --, as in `ofs check-slot -- npm run check`\n",
            );
            return EXIT.usage;
          }
          if (queue === NO_QUEUE || !QUEUE_NAME.test(queue)) {
            io.stderr(
              `error: ${JSON.stringify(queue)} is not a queue name (lower case letters, digits and -)\n`,
            );
            return EXIT.usage;
          }
          const command = words.map(shellWord).join(" ");
          let waited = false;
          const slot = await runtime.queue.take({
            queue,
            label: command,
            onWaiting: (wait) => {
              waited = true;
              io.stderr(waitingLine(wait, command));
            },
          });
          if (waited)
            io.stderr(
              `got a slot of the ${queue} queue after ${Math.round(slot.waitedMs / 1000)}s\n`,
            );
          try {
            return await runCommand(command, io);
          } finally {
            slot.release();
          }
        }),
      );
  },
};
