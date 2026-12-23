/**
 * The security rules of the control room as middleware (docs/design/ui-transition.md, section
 * 10). The rules themselves are those of `src/ui/server/http.ts`, imported and not copied, so the
 * two servers cannot come apart: the same headers, the same `Host` values, the same methods.
 */
import { type HttpBindings, RequestError } from "@hono/node-server";
import { RESPONSE_ALREADY_SENT } from "@hono/node-server/utils/response";
import type { Context, MiddlewareHandler } from "hono";
import {
  foreignHost,
  guardHost,
  guardMethod,
  HttpError,
  SECURITY_HEADERS,
} from "../../ui/server/http.js";
import type { Identity } from "./access.js";

export interface AppEnv {
  Bindings: HttpBindings;
  /** Who sent the request, once `identified` of `access.ts` has let it pass. */
  Variables: { identity: Identity };
}

/**
 * First of all: the headers go on the response before anything can answer it, so an error, a
 * stream and a handler that writes for itself all carry them. The two routes that serve framed
 * content (the evidence sheet, a document) replace the policy with their own narrower one.
 */
export const securityHeaders: MiddlewareHandler<AppEnv> = async (c, next) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS))
    c.env.outgoing.setHeader(name, value);
  await next();
};

/** 403 unless `Host` is this server's own loopback address and port (keeps DNS rebinding out). */
export function ownHostOnly(port: () => number): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    guardHost(c.env.incoming, port());
    await next();
  };
}

/** 405 with `Allow: GET` for every other method: no route changes anything. */
export const getOnly: MiddlewareHandler<AppEnv> = async (c, next) => {
  guardMethod(c.env.incoming);
  await next();
};

/** The answer to a request that failed: the status of an `HttpError`, 500 for anything else. */
function errorResponse(error: Error): Response {
  const known = error instanceof HttpError;
  const headers = new Headers(known ? error.headers : undefined);
  headers.set("Content-Type", "application/json; charset=utf-8");
  return new Response(JSON.stringify({ error: error.message }), {
    status: known ? error.status : 500,
    headers,
  });
}

/** Answers a request whose handler failed; one that had begun its answer is ended there. */
export function failed(error: Error, c: Context<AppEnv>): Response {
  if (!c.env.outgoing.headersSent) return errorResponse(error);
  c.env.outgoing.end();
  return RESPONSE_ALREADY_SENT;
}

/**
 * Answers a request the middleware could not. Its address is made valid before it is parsed
 * (`server.ts`), so one that cannot be parsed has a `Host` that is no host name at all: refused
 * like any other that is not this server's, with the same headers.
 */
export function refuse(error: unknown): Response {
  const response = errorResponse(
    error instanceof RequestError ? foreignHost() : new Error("internal error"),
  );
  for (const [name, value] of Object.entries(SECURITY_HEADERS))
    response.headers.set(name, value);
  return response;
}
