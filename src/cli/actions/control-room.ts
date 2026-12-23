/**
 * The work of `ofs control-room`: the control room's server as a process of its own, the child
 * that `ofs start --serve` supervises (`supervise.ts`). It checks its options as the runner did,
 * so a server that other machines reach does not start open whoever starts it, prints its address
 * once it listens, and serves until its standard input closes: the runner closes it to stop the
 * server, and it closes by itself when the runner is gone.
 *
 * Like `ui.ts` this module reaches neither `../shared.js` nor `../exit.js`: the process it runs
 * in holds nothing that runs a task, and answers a gate through the server's acting folder alone
 * (`test/ui/imports.test.ts`).
 */
import type { CliContext } from "../context.js";
import { planServe, serveControlRoom, type ServeFlags } from "./serve.js";

/** Settles when the runner closed this process's input, or is gone, or the process is told to end. */
function released(): Promise<void> {
  return new Promise((done) => {
    process.stdin.once("end", done);
    process.stdin.once("close", done);
    process.stdin.once("error", done);
    process.stdin.resume();
    process.once("SIGTERM", done);
    // Ctrl-C in the runner's terminal reaches this process too: the runner decides when it ends.
    // Started by hand in a terminal, there is no runner, and Ctrl-C ends it.
    process.on("SIGINT", () => {
      if (process.stdin.isTTY) done();
    });
  });
}

export async function controlRoomAction(
  context: CliContext,
  opts: Pick<ServeFlags, "port" | "host" | "readOnly">,
): Promise<void> {
  const env = context.options.env ?? process.env;
  try {
    const plan = planServe({ ...opts, serve: true }, env);
    if (plan === undefined) return;
    const serving = await serveControlRoom(plan, env);
    context.io.stdout(`control room: ${serving.url}\n`);
    await released();
    await serving.close();
    context.setExitCode(0);
  } catch (error) {
    context.io.stderr(
      `error: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    context.setExitCode(2);
  }
}
