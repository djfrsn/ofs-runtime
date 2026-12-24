/**
 * The classic page's server (`ofs ui --classic`): a read-only control room over the event logs of
 * every factory registered in `$OFS_HOME`. See docs/ui.md.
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
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { ReadHome } from "../../runtime/read.js";
import { UiContext } from "./context.js";
import {
  guardHost,
  guardMethod,
  HttpError,
  sendBytes,
  sendError,
  sendJson,
} from "./http.js";
import { LiveHub } from "./live.js";
import { listenOnLoopback, UiPortBusyError } from "./loopback.js";
import { PAGE_KINDS, readPageFile } from "./page-file.js";
import { DEFAULT_UI_PORT } from "./port.js";
import { matchRoute } from "./routes.js";
import { readThemeFile, themesResponse } from "./theme.js";

/** The default port of `ofs ui` (`port.ts`, so `ofs ui --help` loads no server). */
export { DEFAULT_UI_PORT, UiPortBusyError };

export interface UiServerOptions {
  home: ReadHome;
  /** Default `DEFAULT_UI_PORT`; 0 picks a free port. */
  port?: number;
  /** Folder of the built page (`index.html`, scripts, styles). Default: `pageRoot()`. */
  webRoot?: string;
  /**
   * The person's own theme (`ofs ui --classic --theme`), served at `/theme.css` and read on every request.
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

/**
 * Paths of the page's own files: lowercase names, no dots but the extension, no `..`. The
 * page's build names its files to fit (`ui/vite.config.ts`), and the build checks that it did.
 */
const ASSET = /^\/(?:[a-z0-9-]+\/){0,3}[a-z0-9-]+\.(?:js|css|svg)$/;

/** The folder of the built page next to this module: `dist/ui/app`, built from `ui/`. */
export function pageRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../app");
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
  const { type, body } = readPageFile(webRoot, rel, PAGE_KINDS);
  sendBytes(res, type, body);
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
  const webRoot = options.webRoot ?? pageRoot();
  const { themeFile } = options;
  const now = options.now ?? options.home.now;
  const offset =
    options.offsetMinutes ?? (() => -new Date(now()).getTimezoneOffset());
  const ctx = new UiContext(options.home, now, offset);
  const hub = new LiveHub(ctx, options.pollMs ?? 500);

  const handler = (req: IncomingMessage, res: ServerResponse, port: number) => {
    try {
      guardHost(req, port);
      guardMethod(req);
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
        // A route may answer later (the Blueprint reads and resolves the factory's files).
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

  const listening = await listenOnLoopback(
    handler,
    options.port ?? DEFAULT_UI_PORT,
  );
  return {
    port: listening.port,
    url: `http://127.0.0.1:${listening.port}/`,
    addresses: () => listening.addresses(),
    close: async () => {
      hub.closeAll();
      await listening.close();
    },
  };
}
