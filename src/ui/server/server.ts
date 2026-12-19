/**
 * The control room's server (`ofs ui`): a read-only web page over the event logs of every
 * factory registered in `$OFS_HOME`. See docs/ui.md.
 *
 * - Listens on loopback only: 127.0.0.1, and ::1 on the same port when the machine has it.
 *   There is no option to listen anywhere else.
 * - Answers only requests whose `Host` is its own loopback address and port (403 otherwise),
 *   only `GET` (405 with `Allow: GET` otherwise), never with a CORS header, always with a strict
 *   Content-Security-Policy and the other headers of `http.ts`.
 * - Reads through `ReadHome` (stores and `runtime.db` opened read-only). It imports no module that
 *   answers a gate, cancels, retries or runs a task; `test/ui/imports.test.ts` checks that.
 * - Writes nothing to disk and offers no export.
 */
import { readFileSync, realpathSync, statSync } from "node:fs";
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, extname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReadHome } from "../../runtime/read.js";
import { UiContext } from "./context.js";
import { guard, HttpError, sendBytes, sendError, sendJson } from "./http.js";
import { LiveHub } from "./live.js";
import { matchRoute } from "./routes.js";
import { readThemeFile, themesResponse } from "./theme.js";

/** The default port of `ofs ui`. */
export const DEFAULT_UI_PORT = 7419;

/** The port is taken on 127.0.0.1. */
export class UiPortBusyError extends Error {
  readonly port: number;

  constructor(port: number) {
    super(
      `port ${port} on 127.0.0.1 is in use; choose another with --port <n> (or --port 0 for a free one)`,
    );
    this.port = port;
  }
}

export interface UiServerOptions {
  home: ReadHome;
  /** Default `DEFAULT_UI_PORT`; 0 picks a free port. */
  port?: number;
  /** Folder of the built page (`index.html`, scripts, styles). Default: `pageRoot(false)`. */
  webRoot?: string;
  /**
   * The person's own theme (`ofs ui --theme`), served at `/theme.css` and read on every request.
   * Without one, `/theme.css` is an empty stylesheet.
   */
  themeFile?: string;
  /** Clock in ms. Default: the home's clock. */
  now?: () => number;
  /** Minutes east of UTC for "today". Default: this machine's zone. */
  offsetMinutes?: () => number;
  /** How often the live stream checks the logs. Default 500 ms. */
  pollMs?: number;
}

export interface UiServer {
  port: number;
  /** The page's address: `http://127.0.0.1:<port>/`. */
  url: string;
  /** Every address listened on (loopback only). */
  addresses(): AddressInfo[];
  close(): Promise<void>;
}

const TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".svg", "image/svg+xml"],
]);

/**
 * Paths of the page's own files: lowercase names, no dots but the extension, no `..`. The new
 * page's build names its files to fit (`ui/vite.config.ts`), and the build checks that it did.
 */
const ASSET = /^\/(?:[a-z0-9-]+\/){0,3}[a-z0-9-]+\.(?:js|css|svg)$/;

/**
 * The folder of the built page next to this module: the new page (`dist/ui/app`), or the old one
 * (`dist/ui/web`, `ofs ui --legacy-page`) until it is deleted.
 */
export function pageRoot(legacy: boolean): string {
  return resolve(
    dirname(fileURLToPath(import.meta.url)),
    legacy ? "../web" : "../app",
  );
}

/** `/theme.css`: the person's theme file as it is on disk now, or an empty stylesheet. */
function serveTheme(res: ServerResponse, themeFile: string | undefined): void {
  // A file that cannot be served fails the request with 500 and a reason that names no path.
  const css =
    themeFile === undefined
      ? Buffer.alloc(0)
      : readThemeFile(themeFile, "the theme file");
  sendBytes(res, "text/css; charset=utf-8", css);
}

function serveAsset(res: ServerResponse, webRoot: string, path: string): void {
  const rel = path === "/" ? "index.html" : path.slice(1);
  let file: string;
  try {
    const root = realpathSync(webRoot);
    file = realpathSync(join(root, rel));
    if (!file.startsWith(root + sep) || !statSync(file).isFile())
      throw new Error("outside");
  } catch {
    throw new HttpError(404, "not found");
  }
  const type = TYPES.get(extname(file));
  if (type === undefined) throw new HttpError(404, "not found");
  sendBytes(res, type, readFileSync(file));
}

/** The address a server listens on, while it listens on one; a closed server is on none. */
function listeningAddress(server: Server): AddressInfo[] {
  const address = server.address();
  // Not a string: this server listens on TCP, never on a pipe or a socket file.
  return address instanceof Object ? [address] : [];
}

/** The address of a server that has just started listening on TCP. */
function boundAddress(server: Server): AddressInfo {
  const [address] = listeningAddress(server);
  if (address === undefined) throw new Error("the server is not listening");
  return address;
}

function listen(server: Server, port: number, host: string): Promise<void> {
  return new Promise((resolveListen, reject) => {
    const onError = (error: Error) => {
      server.off("listening", onListening);
      reject(error);
    };
    const onListening = () => {
      server.off("error", onError);
      resolveListen();
    };
    server.once("error", onError);
    server.once("listening", onListening);
    server.listen({ port, host, exclusive: true });
  });
}

/** Answers a request that failed: its own status for an `HttpError`, 500 for anything else. */
function fail(res: ServerResponse, error: unknown): void {
  if (res.headersSent) {
    res.end();
    return;
  }
  sendError(
    res,
    error instanceof HttpError
      ? error
      : new HttpError(
          500,
          error instanceof Error ? error.message : String(error),
        ),
  );
}

export async function startUiServer(
  options: UiServerOptions,
): Promise<UiServer> {
  const webRoot = options.webRoot ?? pageRoot(false);
  const { themeFile } = options;
  const now = options.now ?? options.home.now;
  const offset =
    options.offsetMinutes ?? (() => -new Date(now()).getTimezoneOffset());
  const ctx = new UiContext(options.home, now, offset);
  const hub = new LiveHub(ctx, options.pollMs ?? 500);
  let port = 0;

  const handler = (req: IncomingMessage, res: ServerResponse) => {
    try {
      guard(req, port);
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
      const path = url.pathname;
      if (path === "/api/live") {
        hub.connect(res);
        return;
      }
      if (path === "/api/themes") {
        sendJson(res, 200, themesResponse(themeFile));
        return;
      }
      if (path === "/theme.css") {
        serveTheme(res, themeFile);
        return;
      }
      if (path.startsWith("/api/")) {
        const found = matchRoute(path);
        if (!found) throw new HttpError(404, "no such route");
        const value = found.route.handle({
          ctx,
          url,
          params: found.params,
          res,
        });
        // A route may answer later (the factory map reads and resolves the factory's files).
        if (value instanceof Promise) {
          value
            .then((settled) =>
              settled === undefined ? undefined : sendJson(res, 200, settled),
            )
            .catch((error: unknown) => fail(res, error));
          return;
        }
        if (value !== undefined) sendJson(res, 200, value);
        return;
      }
      if (path === "/favicon.ico") {
        serveAsset(res, webRoot, "/favicon.svg");
        return;
      }
      if (path !== "/" && !ASSET.test(path))
        throw new HttpError(404, "not found");
      serveAsset(res, webRoot, path);
    } catch (error) {
      fail(res, error);
    }
  };

  const v4 = createServer(handler);
  try {
    await listen(v4, options.port ?? DEFAULT_UI_PORT, "127.0.0.1");
  } catch (error) {
    if (
      error instanceof Error &&
      "code" in error &&
      error.code === "EADDRINUSE"
    )
      throw new UiPortBusyError(options.port ?? DEFAULT_UI_PORT);
    throw error;
  }
  port = boundAddress(v4).port;
  const servers: Server[] = [v4];
  // IPv6 loopback on the same port, when the machine has one; nothing else.
  const v6 = createServer(handler);
  try {
    await listen(v6, port, "::1");
    servers.push(v6);
  } catch {
    v6.close();
  }

  return {
    port,
    url: `http://127.0.0.1:${port}/`,
    addresses: () => servers.flatMap(listeningAddress),
    close: async () => {
      hub.closeAll();
      await Promise.all(
        servers.map(
          (s) =>
            new Promise<void>((done) => {
              s.close(() => done());
              s.closeAllConnections();
            }),
        ),
      );
    },
  };
}
