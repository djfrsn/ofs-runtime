/**
 * The control room's server (`ofs ui`, `ofs start --serve`), on Hono (docs/ui.md, "Security model"):
 *
 * - It listens on loopback only (`loopback.ts`), unless it is given one other address or name and
 *   an access that is not the open one (`network.ts`, which refuses anything else).
 * - Every rule of `policy.ts` runs before any route, and then `identified` of `access.ts`: the
 *   one place that says who sent a request.
 * - Every read goes through `stores.ts`. No read reaches a module that answers a gate, cancels,
 *   retries or runs a task; `test/ui/imports.test.ts` checks that.
 * - It acts through one folder, `act/`, which this module loads unless the server is read-only,
 *   and which nothing else reaches (the same test). An act takes who sent it from `identified`.
 * - It serves the page's own built files by name. A read writes nothing to disk.
 */
import type { IncomingMessage, ServerResponse } from "node:http";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { getRequestListener } from "@hono/node-server";
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response";
import { type Context, Hono } from "hono";
import { sampleMemory } from "../../runtime/sampling.js";
import { HttpError } from "../../ui/server/http.js";
import { listenOnLoopback } from "../../ui/server/loopback.js";
import {
  PAGE_KINDS,
  readPageFile,
  type ServedKinds,
} from "../../ui/server/page-file.js";
import { DEFAULT_UI_PORT } from "../../ui/server/port.js";
import type { UiServer, UiServerOptions } from "../../ui/server/server.js";
import { GATE_RIGHTS_PATH, SESSION_PATH, TASK_RIGHTS_PATH } from "../act.js";
import { type Access, identified } from "./access.js";
import { listenOnNetwork, namedHostOnly, networkUrl } from "./network.js";
import {
  type AppEnv,
  failed,
  getOnly,
  ownHostOnly,
  refuse,
  securityHeaders,
} from "./policy.js";
import {
  actsOf,
  gateRights,
  taskRights,
  newActToken,
  READ_ONLY,
  sessionOf,
  starterOf,
} from "./session.js";
import { startedBy } from "./started-by.js";
import { FactoryStores } from "./stores.js";
import { colourThemes, readColourTheme } from "./theme.js";

/** What the page is made of, the fonts it ships included. */
const KINDS: ServedKinds = new Map([...PAGE_KINDS, [".woff2", "font/woff2"]]);

/**
 * Paths of the page's own files: lowercase names, no dots but the extension, no `..`. The page's
 * build names its files to fit (`app/vite.config.ts`), and `scripts/build-app.mjs` checks it.
 */
const ASSET = /^\/(?:[a-z0-9-]+\/){0,3}[a-z0-9-]+\.(?:js|css|svg|woff2)$/;

/** One name in an address of the page. An encoded slash, backslash, dot or NUL is in none. */
const PAGE_NAME = /^(?:[\w.~-]|%(?!2[ef]|5c|00)[\da-f]{2})+$/i;

/**
 * Whether a path is an address of the page itself (`/<factory>/<page>` and deeper, or the workbench
 * of its design). The page reads the address and says when there is nothing at it; the path never
 * chooses a file. A path that names one (its last name has a dot) is no address of the page, so a
 * file that is not there is a 404, but for a released version, whose name has dots of its own
 * (`/<factory>/inbox/1.4.0`). Neither is one whose first name has a dot: no factory id does.
 */
function isPageAddress(path: string): boolean {
  if (path === "/") return true;
  const names = path.replace(/\/$/, "").split("/").slice(1);
  const isVersion = names.length === 3 && names[1] === "inbox";
  const undotted = isVersion ? [names.at(0)] : [names.at(0), names.at(-1)];
  return (
    names.every((name) => PAGE_NAME.test(name)) &&
    undotted.every((name) => name?.includes(".") === false)
  );
}

/** An address that nothing answers. */
const UNREADABLE = "/unreadable.address";

/** A `.` or `..` that is a whole segment, also encoded. A URL parser reads a backslash as a slash. */
const DOT_SEGMENT = /[\\/](?:\.|%2e){1,2}(?=[\\/]|$)/i;

/** The folder of the built page next to this module: `dist/app/page`, built from `app/`. */
function appPageRoot(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../page");
}

/**
 * The path and query of a request, with dot segments resolved, as a URL parser reads them. Done
 * before Hono sees the request, so one reading of the address holds everywhere. An address that is no
 * URL at all becomes one that nothing answers, and so does one whose dot segments lead to an address
 * of the page: a browser resolves them before it asks, so such a request is not the page's.
 */
function readTarget(raw = "/"): string {
  const url = URL.parse(raw, "http://127.0.0.1");
  if (url === null) return UNREADABLE;
  const { pathname, search } = url;
  const led = DOT_SEGMENT.test(raw.replace(/[?#].*$/s, ""));
  if (led && pathname !== "/" && isPageAddress(pathname)) return UNREADABLE;
  return pathname + search;
}

function sendJson(c: Context<AppEnv>, value: unknown): Response {
  return c.body(JSON.stringify(value), 200, {
    "Content-Type": "application/json; charset=utf-8",
  });
}

function sendPageFile(c: Context<AppEnv>, webRoot: string): Response {
  const path = c.req.path;
  let name: string;
  if (isPageAddress(path)) name = "index.html";
  else if (path === "/favicon.ico") name = "favicon.svg";
  else if (ASSET.test(path)) name = path.slice(1);
  else throw new HttpError(404, "not found");
  const { type, body } = readPageFile(webRoot, name, KINDS);
  return c.body(body, 200, { "Content-Type": type });
}

export interface AppServerOptions extends UiServerOptions {
  /**
   * Who sends a request. Default: whoever started the server (`started-by.ts`), which only loopback
   * may be served with.
   */
  access?: Access;
  /** Turns the acting routes off, whoever started the server: they answer 403 and are not loaded. */
  readOnly?: boolean;
  /** The one address or host name to listen on in place of loopback; it needs `access`. */
  host?: string;
  /** How the page's "start the runner" finds the command, for a test; this build's without it. */
  runner?: { entry?: string; waitMs?: number };
}

/** Every address of an act. `act/mount.ts` answers them; a read-only server refuses them here. */
const ACT_ROUTES = "/api/act/*";

async function createApp(
  options: AppServerOptions,
  stores: FactoryStores,
  port: () => number,
): Promise<Hono<AppEnv>> {
  const { themeFile, webRoot = appPageRoot(), readOnly = false } = options;
  const app = new Hono<AppEnv>({
    // The path as it was sent: a handler decodes its own parameters, once.
    getPath: (request) => new URL(request.url).pathname,
  });
  app.onError(failed);
  const { host, access = startedBy(stores.machine) } = options;
  app.use(
    securityHeaders,
    host === undefined ? ownHostOnly(port) : namedHostOnly(host, port),
    identified(access),
  );
  // The one place that reaches the acting folder, and only for a server that may act.
  const token = readOnly ? undefined : newActToken();
  if (token === undefined)
    app.all(ACT_ROUTES, () => {
      throw new HttpError(403, `forbidden: ${READ_ONLY}`);
    });
  else {
    const { mountAct } = await import("./act/mount.js");
    mountAct(app, { env: stores.machine.env, token, runner: options.runner });
  }
  app.use(getOnly);
  app.get(SESSION_PATH, (c) =>
    sendJson(c, sessionOf(c.get("identity"), readOnly, token)),
  );
  app.get(`${GATE_RIGHTS_PATH}/:gate`, (c) =>
    sendJson(
      c,
      gateRights(
        stores,
        stores.machine,
        actsOf(c.get("identity"), readOnly),
        c.req.param("gate"),
      ),
    ),
  );
  app.get(`${TASK_RIGHTS_PATH}/:task`, (c) =>
    sendJson(
      c,
      taskRights(
        stores,
        stores.machine,
        {
          acts: actsOf(c.get("identity"), readOnly),
          starter: starterOf(c.get("identity"), readOnly),
        },
        c.req.param("task"),
      ),
    ),
  );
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
  options: AppServerOptions,
): Promise<UiServer> {
  const stores = new FactoryStores(options);
  let port = 0;
  const app = await createApp(options, stores, () => port);
  const answer = getRequestListener(app.fetch, {
    // Only so that a request without a `Host` reaches the check that refuses it.
    hostname: "127.0.0.1",
    errorHandler: refuse,
    // The adapter would otherwise replace `Request` and `Response` for the whole process.
    overrideGlobalObjects: false,
  });
  const { host } = options;
  const wanted = options.port ?? DEFAULT_UI_PORT;
  const serve = (req: IncomingMessage, res: ServerResponse) => {
    req.url = readTarget(req.url);
    void answer(req, res);
  };
  const listening =
    host === undefined
      ? await listenOnLoopback(serve, wanted)
      : await listenOnNetwork(serve, wanted, host, options.access);
  port = listening.port;
  // A server that only reads writes nothing at all, so its memory is not recorded.
  const stopSampling =
    options.readOnly === true
      ? undefined
      : sampleMemory(
          stores.machine.env,
          "control-room",
          (line) => void process.stderr.write(`${line}\n`),
        );
  return {
    port,
    url:
      host === undefined ? `http://127.0.0.1:${port}/` : networkUrl(host, port),
    addresses: () => listening.addresses(),
    close: async () => {
      stopSampling?.();
      stores.close();
      await listening.close();
    },
  };
}
