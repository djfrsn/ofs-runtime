/**
 * The work of `ofs ui`: the control room, local and read-only, over every registered factory
 * (docs/ui.md). `src/cli/commands/ui.ts` declares the command.
 *
 * Like `mcp.ts`, this module imports neither `../shared.js` nor `../exit.js` (they reach the
 * human-only module): the server reads `$OFS_HOME` through `ReadHome`, opened read-only, and
 * cannot cancel, retry or run a task. The server of `--next` answers a gate through its acting
 * folder alone (`src/app/server/act/`), and not at all with `--read-only`.
 * `test/ui/imports.test.ts` checks the import graph.
 */
import { resolve } from "node:path";
import { openFile } from "../../proof/open.js";
import { openReadHome, type ReadHome } from "../../runtime/read.js";
import {
  DEFAULT_UI_PORT,
  pageRoot,
  startUiServer,
} from "../../ui/server/server.js";
import { readThemeFile } from "../../ui/server/theme.js";
import type { Acts } from "../../app/act.js";
import type { AppServerOptions } from "../../app/server/server.js";
import type { CliContext } from "../context.js";

export interface UiOptions {
  port?: string;
  open?: boolean;
  theme?: string;
  /** Start the new control room (`src/app/server`, the page of `app/`) and not this one. */
  next?: boolean;
  host?: string;
  /** With `--next`: the acting routes are off. */
  readOnly?: boolean;
}

/** The addresses the control room listens on, by each name a person may give them. */
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

function parsePort(value: string): number {
  if (!/^\d{1,5}$/.test(value) || Number(value) > 65535)
    throw new Error(
      `--port must be a port number from 0 to 65535, not ${JSON.stringify(value)}`,
    );
  return Number(value);
}

/**
 * The theme file's absolute path, once `read` (what the server will read it with) accepts the
 * file; a usage error otherwise.
 */
function checkTheme(
  path: string,
  read: (path: string, name: string) => Buffer,
): string {
  const absolute = resolve(path);
  read(absolute, `--theme ${path}:`);
  return absolute;
}

/** Refuses `--host` without `--next`, and with it any address but a loopback one. */
function checkNext(opts: UiOptions): void {
  if (opts.next !== true) {
    if (opts.host !== undefined)
      throw new Error("--host is an option of ofs ui --next");
    return;
  }
  if (opts.host !== undefined && !LOOPBACK.has(opts.host))
    throw new Error(
      `--host ${opts.host}: ofs ui listens only on this machine (127.0.0.1 and ::1); ofs start --serve --host serves it on a network, behind an access token`,
    );
}

/** Starts the control room asked for; the new one is loaded only then. */
async function startControlRoom(opts: UiOptions, home: ReadHome) {
  checkNext(opts);
  const port = opts.port !== undefined ? parsePort(opts.port) : DEFAULT_UI_PORT;
  if (opts.next === true) {
    const { startAppServer } = await import("../../app/server/server.js");
    const { readColourTheme } = await import("../../app/server/theme.js");
    const { whoStarted } = await import("../../app/server/started-by.js");
    const { actsOf } = await import("../../app/server/session.js");
    const readOnly = opts.readOnly === true;
    const options: AppServerOptions = { home, port, readOnly };
    if (opts.theme !== undefined)
      options.themeFile = checkTheme(opts.theme, readColourTheme);
    const server = await startAppServer(options);
    return { server, acts: actsOf(whoStarted(home), readOnly) };
  }
  const server = await startUiServer({
    home,
    port,
    webRoot: pageRoot(),
    ...(opts.theme !== undefined && {
      themeFile: checkTheme(opts.theme, readThemeFile),
    }),
  });
  return { server, acts: undefined };
}

/** The second line of the command's output: whether the page acts, and as whom. */
function actsLine(acts: Acts | undefined): string {
  if (acts === undefined || acts.kind === "none") return "read-only";
  return `answers gates as ${acts.name}${acts.kind === "delegate" ? " (delegate)" : ""}`;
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
    const { server, acts } = await startControlRoom(opts, home);
    const name = opts.next === true ? "control room (next)" : "control room";
    io.stdout(
      `ofs ${name}: ${server.url}\n  ${actsLine(acts)}; Ctrl-C stops it\n`,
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
    // 2: a usage or configuration error (a busy port, a bad --port or --host, a refused --theme), as in docs/cli.md.
    context.setExitCode(2);
  } finally {
    home.close();
  }
}
