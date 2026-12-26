/**
 * HTTP helpers of the control room: security headers on every response, the `Host` check, the
 * method check, and small response writers. No CORS header is ever sent.
 */
import type { IncomingMessage, ServerResponse } from "node:http";

/**
 * Sent on every response. The page loads only its own scripts and styles (no inline script or
 * style), connects only to its own origin, frames only its own documents (the evidence sheet),
 * and cannot be framed itself.
 */
export const SECURITY_HEADERS = {
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; font-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cross-Origin-Resource-Policy": "same-origin",
  "Cross-Origin-Opener-Policy": "same-origin",
  "X-Frame-Options": "DENY",
  "Cache-Control": "no-store",
} as const satisfies Readonly<Record<string, string>>;

/**
 * The policy of the evidence sheet (`src/proof/sheet.ts`), which is HTML of its own served into a
 * frame of the page. It allows the sheet's inline style and the images and videos it inlines as
 * `data:` URIs, and nothing else: no script, nothing loaded over the network, and framing only by
 * this server's own page.
 */
export const SHEET_CSP =
  "default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src data:; script-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

/**
 * The policy of a document attached to a task (`src/documents/`), which is a page written by a
 * person or by an agent, when it is not in a frame of the page: opened by itself, or asked for by
 * anything that does not say it is a frame. `sandbox` with no allowances gives it an opaque origin,
 * no script and no form submission or navigation of its own; `default-src 'none'` with only inline
 * style and `data:` images and media lets a self-contained page still look right and a video it
 * holds play, and lets nothing at all over the network.
 */
const DOCUMENT_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src data:; script-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

/**
 * The policy of the same document in a frame of the page (docs/decisions/document-scripts.md):
 * its own inline scripts run, and nothing else is given to it. `sandbox allow-scripts` keeps the
 * opaque origin, so it has no cookie, no storage and nothing of the page; there is no
 * `allow-same-origin`, no form, no popup, no way to the window above it, no download and no
 * dialog. A script is inline or it is not run, and it cannot make one from text (`eval`). Pictures,
 * media and fonts are `data:` or `blob:`, which the document makes itself; nothing is fetched and no
 * frame, worker or plugin is loaded. Where the frame may go is the page's own `frame-src 'self'`:
 * a document that sends its frame elsewhere is refused there. No policy a browser has today
 * refuses a peer connection (WebRTC): that is the gap the decision names.
 */
const FRAMED_DOCUMENT_CSP =
  "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data: blob:; connect-src 'none'; frame-src 'none'; worker-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

/**
 * The policy of a worker's own picture (`api/worker-icon.ts`), a file of the factory's author. The
 * page draws it as an image, where no script of an SVG runs and nothing is loaded; opened by itself
 * an SVG is a document, and this policy keeps it as still: no script, no origin, nothing loaded but
 * what it holds itself.
 */
const PICTURE_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; script-src 'none'; frame-ancestors 'none'";

/** The `Host` values the server answers to: its own loopback address and port, nothing else. */
function allowedHosts(port: number): Set<string> {
  return new Set([`127.0.0.1:${port}`, `localhost:${port}`, `[::1]:${port}`]);
}

export class HttpError extends Error {
  readonly status: number;
  readonly headers: Record<string, string>;

  constructor(
    status: number,
    message: string,
    headers: Record<string, string> = {},
  ) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

function base(
  res: ServerResponse,
  status: number,
  type: string,
  extra: Record<string, string> = {},
): void {
  res.statusCode = status;
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
  res.setHeader("Content-Type", type);
  for (const [k, v] of Object.entries(extra)) res.setHeader(k, v);
}

export function sendText(
  res: ServerResponse,
  status: number,
  text: string | Buffer,
  extra: Record<string, string> = {},
): void {
  const body = Buffer.isBuffer(text) ? text : Buffer.from(text, "utf8");
  base(res, status, "text/plain; charset=utf-8", {
    "Content-Length": String(body.length),
    ...extra,
  });
  res.end(body);
}

/** The answer to a request that something be done, with nothing to say back: 204. */
export function sendNothing(res: ServerResponse): void {
  res.writeHead(204, SECURITY_HEADERS);
  res.end();
}

/**
 * The evidence sheet, as its own document under `SHEET_CSP`. `X-Frame-Options` is relaxed to
 * `SAMEORIGIN` (the sheet is framed by the page itself); `frame-ancestors 'self'` of the policy
 * is what browsers enforce.
 */
export function sendSheet(res: ServerResponse, html: string): void {
  const body = Buffer.from(html, "utf8");
  base(res, 200, "text/html; charset=utf-8", {
    "Content-Length": String(body.length),
    "Content-Security-Policy": SHEET_CSP,
    "X-Frame-Options": "SAMEORIGIN",
  });
  res.end(body);
}

/** How one document of a task is asked for. */
export interface DocumentAsked {
  /** A frame asked for it (`Sec-Fetch-Dest: iframe`, which a browser sets and a page cannot). */
  framed: boolean;
  /** Its file name, when it is to be saved and not shown. */
  saveAs?: string | undefined;
}

/** A frame asked for this: the browser says so itself, and no script can say it for another request. */
export const askedByFrame = (req: IncomingMessage): boolean =>
  req.headers["sec-fetch-dest"] === "iframe";

/**
 * One document of a task, as its own document under a policy of its own. An HTML page is served as
 * HTML; Markdown and plain text are served as text and are never rendered as HTML by this server.
 * In a frame of the page its inline scripts run (`FRAMED_DOCUMENT_CSP`); by itself none does
 * (`DOCUMENT_CSP`). No cookie and no header that would let it act as the page.
 */
export function sendDocument(
  res: ServerResponse,
  kind: string,
  text: string,
  asked: DocumentAsked = { framed: false },
): void {
  const body = Buffer.from(text, "utf8");
  const type =
    kind === "html" ? "text/html; charset=utf-8" : "text/plain; charset=utf-8";
  const scripts = kind === "html" && asked.framed && asked.saveAs === undefined;
  base(res, 200, type, {
    "Content-Length": String(body.length),
    "Content-Security-Policy": scripts ? FRAMED_DOCUMENT_CSP : DOCUMENT_CSP,
    "X-Frame-Options": "SAMEORIGIN",
    // The name is a plain file name (`DOCUMENT_NAME`): nothing in it needs quoting.
    ...(asked.saveAs !== undefined && {
      "Content-Disposition": `attachment; filename="${asked.saveAs}"`,
    }),
  });
  res.end(body);
}

/** A worker's own picture, or one that came back in a turn, as an image under `PICTURE_CSP`. */
export function sendPicture(
  res: ServerResponse,
  type: string,
  body: Buffer,
): void {
  base(res, 200, type, {
    "Content-Length": String(body.length),
    "Content-Security-Policy": PICTURE_CSP,
  });
  res.end(body);
}

/** Starts a server-sent event stream. */
export function startStream(res: ServerResponse): void {
  base(res, 200, "text/event-stream; charset=utf-8", {
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  res.flushHeaders();
}

/** The refusal of a request that is not for this server's own loopback host. */
export function foreignHost(): HttpError {
  return new HttpError(
    403,
    "forbidden: this server answers only to its own loopback address",
  );
}

/** Rejects a request that is not for this server's own loopback host. */
export function guardHost(req: IncomingMessage, port: number): void {
  const host = req.headers.host;
  if (host === undefined || !allowedHosts(port).has(host)) throw foreignHost();
}

/** Rejects a request that is not a GET. */
export function guardMethod(req: IncomingMessage): void {
  if (req.method !== "GET") {
    throw new HttpError(
      405,
      "method not allowed: the control room is read-only",
      { Allow: "GET" },
    );
  }
}

/**
 * Refuses a request that a page of another site made the browser send, for a read that starts a
 * program: that page could not read the answer, but the program would be started. A caller that is
 * no browser sends no such header.
 */
export function refuseOtherSites(req: IncomingMessage): void {
  const site = req.headers["sec-fetch-site"];
  if (site !== undefined && site !== "same-origin" && site !== "none")
    throw new HttpError(403, "forbidden: asked for by another site's page");
}

/** A positive integer query parameter, or `fallback`. */
export function intParam(
  url: URL,
  name: string,
  fallback: number,
  max = Number.MAX_SAFE_INTEGER,
): number {
  const raw = url.searchParams.get(name);
  if (raw === null || raw === "") return fallback;
  if (!/^\d{1,15}$/.test(raw))
    throw new HttpError(400, `${name} must be a non-negative integer`);
  return Math.min(Number(raw), max);
}
