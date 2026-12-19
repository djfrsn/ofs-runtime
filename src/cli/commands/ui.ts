/**
 * `ofs ui [--port <n>] [--no-open] [--theme <file.css>] [--legacy-page]`: the control room, a
 * local read-only web page over every registered factory (docs/ui.md).
 *
 * Like `mcp.ts`, this module imports neither `../shared.js` nor `../exit.js` (they reach the
 * human-only module): the server opens `$OFS_HOME` read-only through `ReadHome` and cannot answer
 * a gate, cancel, retry or run a task. `test/ui/imports.test.ts` checks the import graph.
 */
import { resolve } from "node:path";
import { openFile } from "../../proof/open.js";
import { openReadHome } from "../../runtime/read.js";
import {
  DEFAULT_UI_PORT,
  pageRoot,
  startUiServer,
} from "../../ui/server/server.js";
import { readThemeFile } from "../../ui/server/theme.js";
import type { CliCommand } from "../context.js";

interface UiOptions {
  port?: string;
  open?: boolean;
  theme?: string;
  legacyPage?: boolean;
}

function parsePort(value: string): number {
  if (!/^\d{1,5}$/.test(value) || Number(value) > 65535)
    throw new Error(
      `--port must be a port number from 0 to 65535, not ${JSON.stringify(value)}`,
    );
  return Number(value);
}

/** The theme file's absolute path, once it is known to be servable; a usage error otherwise. */
function checkTheme(path: string): string {
  const absolute = resolve(path);
  readThemeFile(absolute, `--theme ${path}:`);
  return absolute;
}

/** Waits for Ctrl-C (SIGINT) or SIGTERM. */
function stopped(): Promise<void> {
  return new Promise<void>((done) => {
    const stop = () => {
      process.off("SIGINT", stop);
      process.off("SIGTERM", stop);
      done();
    };
    process.once("SIGINT", stop);
    process.once("SIGTERM", stop);
  });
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
      .option(
        "--theme <file.css>",
        "your own theme: a CSS file served at /theme.css, read again on every reload (at most 256 KiB)",
      )
      .option(
        "--legacy-page",
        "serve the old page instead of the new one (temporary: removed with the old page)",
      )
      .action(async (opts: UiOptions) => {
        const env = context.options.env ?? process.env;
        const home = openReadHome({ env });
        try {
          const port =
            opts.port !== undefined ? parsePort(opts.port) : DEFAULT_UI_PORT;
          const server = await startUiServer({
            home,
            port,
            webRoot: pageRoot(opts.legacyPage === true),
            ...(opts.theme !== undefined && {
              themeFile: checkTheme(opts.theme),
            }),
          });
          io.stdout(
            `ofs control room: ${server.url}\n  read-only; Ctrl-C stops it\n`,
          );
          if (opts.open !== false) openFile(server.url, env);
          await stopped();
          await server.close();
          io.stdout("control room stopped\n");
          context.setExitCode(0);
        } catch (error) {
          io.stderr(
            `error: ${error instanceof Error ? error.message : String(error)}\n`,
          );
          // 2: a usage or configuration error (a busy port, a bad --port, an unreadable --theme), as in docs/cli.md.
          context.setExitCode(2);
        } finally {
          home.close();
        }
      });
  },
};
