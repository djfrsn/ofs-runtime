/**
 * The work of `ofs ui`: the control room, on this machine, over every registered factory
 * (docs/ui.md). `src/cli/commands/ui.ts` declares the command.
 *
 * Like `mcp.ts`, this module imports neither `../shared.js` nor `../exit.js` (they reach the
 * human-only module): the server reads `$OFS_HOME` through `ReadHome`, opened read-only, and acts
 * through its acting folder alone (`src/app/server/act/`), not at all with `--read-only`.
 * `test/ui/imports.test.ts` checks the import graph.
 */
import { resolve } from "node:path";
import { openFile } from "../../proof/open.js";
import { openReadHome, type ReadHome } from "../../runtime/read.js";
import { DEFAULT_UI_PORT } from "../../ui/server/port.js";
import type { Identity } from "../../app/server/access.js";
import type { AppServerOptions } from "../../app/server/server.js";
import type { UiServer } from "../../ui/server/server.js";
import type { CliContext } from "../context.js";

export interface UiOptions {
  port?: string;
  open?: boolean;
  theme?: string;
  /** An address to listen on. Only a loopback one is taken, and it changes nothing. */
  host?: string;
  /** Asked for the page before the control room, which was removed: a usage error says so. */
  classic?: boolean;
  /** What asked for the control room before it was the default. Changes nothing. */
  next?: boolean;
  /** The acting routes are off. */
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

/** Refuses the page that was removed, and any address but a loopback one. */
function checkOptions(opts: UiOptions): void {
  if (opts.classic === true)
    throw new Error(
      "--classic: the classic page was removed; ofs ui serves the control room",
    );
  if (opts.host === undefined) return;
  if (!LOOPBACK.has(opts.host))
    throw new Error(
      `--host ${opts.host}: ofs ui listens only on this machine (127.0.0.1 and ::1); ofs start --serve --host serves it on a network, behind an access token`,
    );
}

/** One line for each flag that was given, is accepted and changes nothing. */
function withoutEffect(opts: UiOptions): string {
  const next =
    "note: --next does nothing: ofs ui serves the control room without it\n";
  const host =
    "note: --host does nothing: ofs ui always listens on this machine only; ofs start --serve --host serves it on a network\n";
  return `${opts.next === true ? next : ""}${opts.host === undefined ? "" : host}`;
}

/** What was started, and what the command says it does. */
interface Started {
  server: UiServer;
  does: string;
}

/** What the page does for whoever started the server, unless it only reads. */
function doesAs({ acts }: Identity): string {
  // An agent's session that names no delegate: it may start a task, as `ofs run` lets it.
  if (acts === undefined || acts.kind === "none")
    return "answers no gate, may start tasks";
  return `answers gates as ${acts.name}${acts.kind === "delegate" ? " (delegate)" : ""}`;
}

/** Starts the server, which is loaded only once the options are fine. */
async function startControlRoom(
  opts: UiOptions,
  home: ReadHome,
): Promise<Started> {
  checkOptions(opts);
  const port = opts.port !== undefined ? parsePort(opts.port) : DEFAULT_UI_PORT;
  const { startAppServer } = await import("../../app/server/server.js");
  const { readColourTheme } = await import("../../app/server/theme.js");
  const { whoStarted } = await import("../../app/server/started-by.js");
  const readOnly = opts.readOnly === true;
  const options: AppServerOptions = { home, port, readOnly };
  if (opts.theme !== undefined)
    options.themeFile = checkTheme(opts.theme, readColourTheme);
  return {
    server: await startAppServer(options),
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
    const { server, does } = await startControlRoom(opts, home);
    const notes = withoutEffect(opts);
    if (notes !== "") io.stderr(notes);
    io.stdout(`ofs control room: ${server.url}\n  ${does}; Ctrl-C stops it\n`);
    if (opts.open !== false) openFile(server.url, env);
    await stopped();
    await server.close();
    io.stdout("control room stopped\n");
    context.setExitCode(0);
  } catch (error) {
    io.stderr(
      `error: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    // 2: a usage or configuration error (a busy port, a bad --port or --host, a refused --theme,
    // --classic), as in docs/cli.md.
    context.setExitCode(2);
  } finally {
    home.close();
  }
}
