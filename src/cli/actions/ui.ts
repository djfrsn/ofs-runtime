/**
 * The work of `ofs ui`: the control room, on this machine, over every registered factory
 * (docs/ui.md). `src/cli/commands/ui.ts` declares the command.
 *
 * Like `mcp.ts`, this module imports neither `../shared.js` nor `../exit.js` (they reach the
 * human-only module): the server reads `$OFS_HOME` through `ReadHome`, opened read-only, and acts
 * through its acting folder alone (`src/app/server/act/`), not at all with `--read-only`. The
 * server of `--classic` cannot act. `test/ui/imports.test.ts` checks the import graph.
 */
import { resolve } from "node:path";
import { openFile } from "../../proof/open.js";
import { openReadHome, type ReadHome } from "../../runtime/read.js";
import { DEFAULT_UI_PORT } from "../../ui/server/port.js";
import { readThemeFile } from "../../ui/server/theme.js";
import type { Identity } from "../../app/server/access.js";
import type { AppServerOptions } from "../../app/server/server.js";
import type { UiServer } from "../../ui/server/server.js";
import type { CliContext } from "../context.js";

export interface UiOptions {
  port?: string;
  open?: boolean;
  theme?: string;
  host?: string;
  /** Start the page before this one (`src/ui/server`, the page of `ui/`), which only reads. */
  classic?: boolean;
  /** What asked for the control room before it was the default. Changes nothing. */
  next?: boolean;
  /** The acting routes are off. The classic page has none, so there it changes nothing. */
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

/** `checkTheme` for a theme of colours: a file only the classic page takes is refused with that said. */
function checkColours(
  path: string,
  read: (path: string, name: string) => Buffer,
): string {
  // Whether there is a file to serve at all: what is refused after this is its text.
  checkTheme(path, readThemeFile);
  try {
    return checkTheme(path, read);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`${reason} (ofs ui --classic takes any theme file)`, {
      cause: error,
    });
  }
}

/** Refuses what the page asked for does not have, and any address but a loopback one. */
function checkOptions(opts: UiOptions): void {
  if (opts.classic === true && opts.next === true)
    throw new Error(
      "--classic and --next ask for two different pages; ofs ui without either serves the control room",
    );
  if (opts.host === undefined) return;
  if (opts.classic === true)
    throw new Error(
      "--host is not an option of ofs ui --classic, which listens only on this machine (127.0.0.1 and ::1)",
    );
  if (!LOOPBACK.has(opts.host))
    throw new Error(
      `--host ${opts.host}: ofs ui listens only on this machine (127.0.0.1 and ::1); ofs start --serve --host serves it on a network, behind an access token`,
    );
}

/** What was started, and the first two lines the command prints of it. */
interface Started {
  server: UiServer;
  name: string;
  does: string;
}

async function startClassic(
  opts: UiOptions,
  home: ReadHome,
  port: number,
): Promise<Started> {
  const { pageRoot, startUiServer } = await import("../../ui/server/server.js");
  const server = await startUiServer({
    home,
    port,
    webRoot: pageRoot(),
    ...(opts.theme !== undefined && {
      themeFile: checkTheme(opts.theme, readThemeFile),
    }),
  });
  return { server, name: "control room (classic)", does: "read-only" };
}

/** What the page does for whoever started the server, unless it only reads. */
function doesAs({ acts }: Identity): string {
  // An agent's session that names no delegate: it may start a task, as `ofs run` lets it.
  if (acts === undefined || acts.kind === "none")
    return "answers no gate, may start tasks";
  return `answers gates as ${acts.name}${acts.kind === "delegate" ? " (delegate)" : ""}`;
}

/** Starts the page asked for; only that one's server is loaded. */
async function startControlRoom(
  opts: UiOptions,
  home: ReadHome,
): Promise<Started> {
  checkOptions(opts);
  const port = opts.port !== undefined ? parsePort(opts.port) : DEFAULT_UI_PORT;
  if (opts.classic === true) return startClassic(opts, home, port);
  const { startAppServer } = await import("../../app/server/server.js");
  const { readColourTheme } = await import("../../app/server/theme.js");
  const { whoStarted } = await import("../../app/server/started-by.js");
  const readOnly = opts.readOnly === true;
  const options: AppServerOptions = { home, port, readOnly };
  if (opts.theme !== undefined)
    options.themeFile = checkColours(opts.theme, readColourTheme);
  return {
    server: await startAppServer(options),
    name: "control room",
    does: readOnly ? "read-only" : doesAs(whoStarted(home)),
  };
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
    const { server, name, does } = await startControlRoom(opts, home);
    io.stdout(`ofs ${name}: ${server.url}\n  ${does}; Ctrl-C stops it\n`);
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
