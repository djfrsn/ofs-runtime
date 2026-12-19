/**
 * `ofs ui [--port <n>] [--no-open]`: the control room, a local read-only web page over every
 * registered factory (docs/ui.md).
 *
 * Like `mcp.ts`, this module imports neither `../shared.js` nor `../exit.js` (they reach the
 * human-only module): the server opens `$OFS_HOME` read-only through `ReadHome` and cannot answer
 * a gate, cancel, retry or run a task. `test/ui/imports.test.ts` checks the import graph.
 */
import { openFile } from "../../proof/open.js";
import { openReadHome } from "../../runtime/read.js";
import { DEFAULT_UI_PORT, startUiServer } from "../../ui/server/server.js";
import type { CliCommand } from "../context.js";

function parsePort(value: string): number {
  if (!/^\d{1,5}$/.test(value) || Number(value) > 65535)
    throw new Error(
      `--port must be a port number from 0 to 65535, not ${JSON.stringify(value)}`,
    );
  return Number(value);
}

export const uiCommand: CliCommand = {
  register(program, context) {
    const { io } = context;
    program
      .command("ui")
      .description(
        "Serve the control room: a read-only web page over every registered factory, on 127.0.0.1",
      )
      .option(
        "--port <n>",
        `port on 127.0.0.1 (default ${DEFAULT_UI_PORT}; 0 picks a free one)`,
      )
      .option("--no-open", "do not open the browser")
      .action(async (opts: { port?: string; open?: boolean }) => {
        const env = context.options.env ?? process.env;
        const home = openReadHome({ env });
        try {
          const port =
            opts.port !== undefined ? parsePort(opts.port) : DEFAULT_UI_PORT;
          const server = await startUiServer({ home, port });
          io.stdout(
            `ofs control room: ${server.url}\n  read-only; Ctrl-C stops it\n`,
          );
          if (opts.open !== false) openFile(server.url, env);
          await new Promise<void>((done) => {
            const stop = () => {
              process.off("SIGINT", stop);
              process.off("SIGTERM", stop);
              done();
            };
            process.once("SIGINT", stop);
            process.once("SIGTERM", stop);
          });
          await server.close();
          io.stdout("control room stopped\n");
          context.setExitCode(0);
        } catch (error) {
          io.stderr(
            `error: ${error instanceof Error ? error.message : String(error)}\n`,
          );
          // 2: a usage or configuration error (a busy port, a bad --port, an unreadable config), as in docs/cli.md.
          context.setExitCode(2);
        } finally {
          home.close();
        }
      });
  },
};
