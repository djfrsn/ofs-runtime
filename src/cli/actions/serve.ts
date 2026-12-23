/**
 * `ofs start --serve`: what the control room's server is started with, checked, and the server
 * itself (docs/design/direction.md, "The processes"). The runner's process uses `planServe`
 * alone, to refuse before anything is opened; the server runs in a process of its own
 * (`control-room.ts`), which the runner supervises (`supervise.ts`).
 *
 * The server is the one of `ofs ui --next` and reads `$OFS_HOME` through `ReadHome`, opened
 * read-only. Nothing here reaches a module that runs a task, and the server answers a gate through
 * its acting folder alone, which `--read-only` keeps it from loading
 * (`test/ui/imports.test.ts`). Since the server has its own process, that it runs no task is a
 * process boundary too.
 */
import {
  ACCESS_DIGEST,
  type Access,
  configuredAccess,
} from "../../app/server/access.js";
import { checkNetwork, isLoopback } from "../../app/server/network.js";
import { openReadHome } from "../../runtime/read.js";
import { DEFAULT_UI_PORT } from "../../ui/server/port.js";

export interface ServeFlags {
  serve?: boolean;
  port?: string;
  host?: string;
  /** `--read-only`: the control room changes nothing, whoever started it. */
  readOnly?: boolean;
}

/** What to serve, checked: nothing has been opened yet. */
export interface ServePlan {
  port: number;
  /** The address or name other machines reach the server by; undefined on loopback. */
  host?: string;
  /** Who may read; undefined for whoever started the server, on this machine. */
  access?: Access;
  /** True when the acting routes are off. */
  readOnly?: boolean;
}

/** A control room that is being served. */
export interface Serving {
  url: string;
  close(): Promise<void>;
}

function parsePort(value: string): number {
  const port = /^\d{1,5}$/.test(value) ? Number(value) : Number.NaN;
  if (!(port <= 65535))
    throw new Error(
      `--port must be a port number from 0 to 65535, not ${JSON.stringify(value)}`,
    );
  return port;
}

/**
 * Reads the options and the environment and refuses what cannot be served, before a store, a
 * port or the runner's lock is opened. `undefined` without `--serve`. An address that is not this
 * machine's own makes the server one that other machines reach, and such a server does not start
 * open: `OFS_ACCESS_TOKEN_SHA256` must say whose requests it answers. When the variable is set,
 * it holds on loopback too.
 */
export function planServe(
  opts: ServeFlags,
  env: NodeJS.ProcessEnv,
): ServePlan | undefined {
  if (opts.serve !== true) {
    if (
      opts.port !== undefined ||
      opts.host !== undefined ||
      opts.readOnly !== undefined
    )
      throw new Error(
        "--port, --host and --read-only are options of ofs start --serve",
      );
    return undefined;
  }
  const plan: ServePlan = {
    port: opts.port === undefined ? DEFAULT_UI_PORT : parsePort(opts.port),
  };
  if (opts.readOnly === true) plan.readOnly = true;
  const access = configuredAccess(env);
  if (access !== undefined) plan.access = access;
  if (opts.host === undefined || isLoopback(opts.host)) return plan;
  try {
    checkNetwork(opts.host, access);
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}; set ${ACCESS_DIGEST} to the SHA-256 of an access token (docs/ui.md, "One command, and a hosted one")`,
      { cause: error },
    );
  }
  plan.host = opts.host;
  return plan;
}

/** Starts the server of `plan` over the home of `env`. */
export async function serveControlRoom(
  plan: ServePlan,
  env: NodeJS.ProcessEnv,
): Promise<Serving> {
  const home = openReadHome({ env });
  try {
    const { startAppServer } = await import("../../app/server/server.js");
    const server = await startAppServer({ home, ...plan });
    return {
      url: server.url,
      close: async () => {
        await server.close();
        home.close();
      },
    };
  } catch (error) {
    home.close();
    throw error;
  }
}
