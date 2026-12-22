/**
 * The new control room's server (`ofs ui --next`), on Hono: slice 0 of
 * docs/design/ui-transition.md. It holds what `ofs ui` holds:
 *
 * - It listens on loopback only (`loopback.ts`); there is no option to listen anywhere else.
 * - Every rule of `policy.ts` runs before any route.
 * - Every read goes through `stores.ts`. Nothing here reaches a module that answers a gate,
 *   cancels, retries or runs a task; `test/ui/imports.test.ts` checks that.
 * - It serves the page's own built files by name, and writes nothing to disk.
 */
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response";
import { type Context, Hono } from "hono";
import { HttpError } from "../../ui/server/http.js";
import { listenOnLoopback } from "../../ui/server/loopback.js";
import {
  PAGE_KINDS,
  readPageFile,
  type ServedKinds,
} from "../../ui/server/page-file.js";
import { DEFAULT_UI_PORT } from "../../ui/server/port.js";
import type { UiServer, UiServerOptions } from "../../ui/server/server.js";
import {
  type AppEnv,
  failed,
  getOnly,
  ownHostOnly,
  refuse,
  securityHeaders,
} from "./policy.js";
import { FactoryStores } from "./stores.js";
import { colourThemes, readColourTheme } from "./theme.js";

/** What the page is made of: as `ofs ui`, and the fonts it ships. */
const KINDS: ServedKinds = new Map([...PAGE_KINDS, [".woff2", "font/woff2"]]);

/**
 * Paths of the page's own files: lowercase names, no dots but the extension, no `..`. The page's
 * build names its files to fit (`app/vite.config.ts`), and `scripts/build-app.mjs` checks it.
 */
const ASSET = /^\/(?:[a-z0-9-]+\/){0,3}[a-z0-9-]+\.(?:js|css|svg|woff2)$/;

/**
 * An address of the page itself (`/f/<factory>/runs`, or the workbench of its design): it names no
 * file, so it holds no dot.
 */
const PAGE_ADDRESS = /^\/(?:workbench|f(?:\/[\w-]+)+)?$/;

/** The folder of the built page next to this module: `dist/app/page`, built from `app/`. */
function appPageRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../page");
}

/**
 * The path and query of a request, with dot segments resolved, as a URL parser reads them. Done
 * before Hono sees the request, so both servers read every address alike. An address that is no
 * URL at all becomes one that nothing answers.
 */
function readTarget(raw: string | undefined): string {
  const url = URL.parse(raw ?? "/", "http://127.0.0.1");
  return url === null ? "/unreadable" : url.pathname + url.search;
}

function sendJson(c: Context<AppEnv>, value: unknown): Response {
  return c.body(JSON.stringify(value), 200, {
    "Content-Type": "application/json; charset=utf-8",
  });
}

function sendPageFile(c: Context<AppEnv>, webRoot: string): Response {
  const path = c.req.path;
  let name: string;
  if (PAGE_ADDRESS.test(path)) name = "index.html";
  else if (path === "/favicon.ico") name = "favicon.svg";
  else if (ASSET.test(path)) name = path.slice(1);
  else throw new HttpError(404, "not found");
  const { type, body } = readPageFile(webRoot, name, KINDS);
  return c.body(body, 200, { "Content-Type": type });
}

function createApp(
  options: UiServerOptions,
  stores: FactoryStores,
  port: () => number,
): Hono<AppEnv> {
  const { themeFile, webRoot = appPageRoot() } = options;
  const app = new Hono<AppEnv>({
    // The path as it was sent: a handler decodes its own parameters, once.
    getPath: (request) => new URL(request.url).pathname,
  });
  app.onError(failed);
  app.use(securityHeaders, ownHostOnly(port), getOnly);
  app.get("/api/live", (c) => {
    stores.follow(c.env.outgoing);
    return RESPONSE_ALREADY_SENT;
  });
  app.get("/api/themes", (c) => sendJson(c, colourThemes(themeFile)));
  app.get("/theme.css", (c) =>
    c.body(
      themeFile === undefined
        ? ""
        : new Uint8Array(readColourTheme(themeFile, "the theme file")),
      200,
      { "Content-Type": "text/css; charset=utf-8" },
    ),
  );
  app.get("/api/*", async (c) => {
    const view = await stores.read(new URL(c.req.url), c.env.outgoing);
    return view === undefined ? RESPONSE_ALREADY_SENT : sendJson(c, view);
  });
  app.get("*", (c) => sendPageFile(c, webRoot));
  return app;
}

export async function startAppServer(
  options: UiServerOptions,
): Promise<UiServer> {
  const stores = new FactoryStores(options);
  let port = 0;
  const app = createApp(options, stores, () => port);
  const answer = getRequestListener(app.fetch, {
    // Only so that a request without a `Host` reaches the check that refuses it.
    hostname: "127.0.0.1",
    errorHandler: refuse,
    // The adapter would otherwise replace `Request` and `Response` for the whole process.
    overrideGlobalObjects: false,
  });
  const listening = await listenOnLoopback((req, res) => {
    req.url = readTarget(req.url);
    void answer(req, res);
  }, options.port ?? DEFAULT_UI_PORT);
  port = listening.port;
  return {
    port,
    url: `http://127.0.0.1:${port}/`,
    addresses: () => listening.addresses(),
    close: async () => {
      stores.close();
      await listening.close();
    },
  };
}
