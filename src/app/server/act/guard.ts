/**
 * What every acting route of the control room asks of a request before it reads the body
 * (docs/ui.md, "The acting routes"). Each refusal is its own answer:
 *
 * - any method but `POST`: 405 with `Allow: POST`;
 * - an `Origin` that is not this server's own: 403. A page of another site that reaches the
 *   server through the browser carries its own origin, and a form carries none that fits;
 * - a token that is not the one this server made when it started: 403. The page reads it from
 *   `GET /api/session`, which another origin cannot read;
 * - a body that is not `application/json`: 415; one over its act's limit: 413.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { MiddlewareHandler } from "hono";
import { bodyLimit } from "hono/body-limit";
import {
  ACT_BODY_LIMIT,
  ACT_TOKEN_HEADER,
  START_BODY_LIMIT,
  START_PATH,
} from "../../act.js";
import { HttpError } from "../../../ui/server/http.js";
import type { AppEnv } from "../policy.js";

const sha256 = (text: string) => createHash("sha256").update(text).digest();

/** One header of a request, when it was sent once. */
const header = (value: string | string[] | undefined) =>
  Array.isArray(value) ? undefined : value;

/** Refuses what is not a `POST` of JSON from this server's own page, with this server's token. */
export function ownPageOnly(token: string): MiddlewareHandler<AppEnv> {
  const expected = sha256(token);
  return async (c, next) => {
    const { method, headers } = c.env.incoming;
    if (method !== "POST")
      throw new HttpError(405, "method not allowed: acts are sent by POST", {
        Allow: "POST",
      });
    // `Host` was held to this server's own names before any route (`policy.ts`, `network.ts`).
    if (header(headers.origin) !== `http://${headers.host}`)
      throw new HttpError(
        403,
        "forbidden: an act is sent by this control room's own page, and the Origin of this request is not its own",
      );
    const sent = header(headers[ACT_TOKEN_HEADER]) ?? "";
    if (!timingSafeEqual(sha256(sent), expected))
      throw new HttpError(
        403,
        `forbidden: the ${ACT_TOKEN_HEADER} header does not carry this server's token; read /api/session again`,
      );
    const type = header(headers["content-type"]) ?? "";
    if (!/^application\/json\s*(?:;|$)/i.test(type))
      throw new HttpError(
        415,
        "unsupported media type: the body of an act is application/json",
      );
    await next();
  };
}

const atMost = (maxSize: number): MiddlewareHandler<AppEnv> =>
  bodyLimit({
    maxSize,
    onError: () => {
      throw new HttpError(
        413,
        `payload too large: the body of this act has at most ${maxSize} bytes`,
      );
    },
  });

const anAct = atMost(ACT_BODY_LIMIT);
/** A start alone may be larger: it carries the documents of its task. */
const aStart = atMost(START_BODY_LIMIT);

/** 413 for a body over its act's limit, whether it says its length or not. */
export const boundedBodyOnly: MiddlewareHandler<AppEnv> = (c, next) =>
  c.req.path === START_PATH ? aStart(c, next) : anAct(c, next);
