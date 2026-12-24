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
 * person or by an agent, served into a frame of the page. `sandbox` with no allowances gives it
 * an opaque origin and no form submission or navigation of its own; `default-src 'none'` with
 * only inline style and `data:` images and media lets a self-contained page still look right and
 * a video it holds play, and lets nothing at all over the network. Framing only by this server's own page.
 */
const DOCUMENT_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; media-src data:; script-src 'none'; connect-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'self'";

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

export function sendJson(
  res: ServerResponse,
  status: number,
  value: unknown,
): void {
  const body = JSON.stringify(value);
  base(res, status, "application/json; charset=utf-8", {
    "Content-Length": String(Buffer.byteLength(body)),
  });
  res.end(body);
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

export function sendBytes(
  res: ServerResponse,
  type: string,
  body: Buffer,
): void {
  base(res, 200, type, { "Content-Length": String(body.length) });
  res.end(body);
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

/**
 * One document of a task, as its own document under `DOCUMENT_CSP`. An HTML page is served as
 * HTML (into a sandboxed frame); Markdown and plain text are served as text and are never
 * rendered as HTML by this server. No cookie and no header that would let it act as the page.
 */
export function sendDocument(
  res: ServerResponse,
  kind: string,
  text: string,
): void {
  const body = Buffer.from(text, "utf8");
  const type =
    kind === "html" ? "text/html; charset=utf-8" : "text/plain; charset=utf-8";
  base(res, 200, type, {
    "Content-Length": String(body.length),
    "Content-Security-Policy": DOCUMENT_CSP,
    "X-Frame-Options": "SAMEORIGIN",
  });
  res.end(body);
}

export function sendError(res: ServerResponse, error: HttpError): void {
  const body = JSON.stringify({ error: error.message });
  base(res, error.status, "application/json; charset=utf-8", {
    "Content-Length": String(Buffer.byteLength(body)),
    ...error.headers,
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
