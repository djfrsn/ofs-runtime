/**
 * The standard output and error of the command, and what happens when their reader has gone
 * (`ofs log <task> | head -1`). The write then fails, and without a listener Node ends the process
 * with a stack trace in the middle of its work. Here the lines nobody reads are dropped, the
 * command goes on to its end and keeps its exit code. A command that would go on for ever listens
 * to `closed` and stops (docs/cli.md, "Exit codes").
 */
import type { CliIO } from "./context.js";

/** What a write to a closed pipe fails with; `EOF` is what Windows may say. */
const READER_GONE: readonly unknown[] = ["EPIPE", "EOF"];

/** Drops what is written once the reader has gone; any other error still ends the process. */
function whenGone(stream: NodeJS.WriteStream, gone: () => void): void {
  stream.on("error", (error: NodeJS.ErrnoException) => {
    if (!READER_GONE.includes(error.code)) throw error;
    gone();
  });
}

/** The output of this process. Made once: it listens to both streams until the process ends. */
export function processIO(): CliIO {
  const closed = new AbortController();
  whenGone(process.stdout, () => closed.abort());
  whenGone(process.stderr, () => undefined);
  return {
    stdout: (text) => void process.stdout.write(text),
    stderr: (text) => void process.stderr.write(text),
    closed: closed.signal,
  };
}
