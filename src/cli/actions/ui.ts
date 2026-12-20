/**
 * The work of `ofs ui`: the control room, a local read-only web page over every registered
 * factory (docs/ui.md). `src/cli/commands/ui.ts` declares the command.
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
import type { CliContext } from "../context.js";

export interface UiOptions {
  port?: string;
  open?: boolean;
  theme?: string;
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

export async function uiAction(
  context: CliContext,
  opts: UiOptions,
): Promise<void> {
  const { io } = context;
  const env = context.options.env ?? process.env;
  const home = openReadHome({ env });
  try {
    const port =
      opts.port !== undefined ? parsePort(opts.port) : DEFAULT_UI_PORT;
    const server = await startUiServer({
      home,
      port,
      webRoot: pageRoot(),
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
}
