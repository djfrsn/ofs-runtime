/**
 * Who a request comes from: the one place every request of the control room's server passes
 * before a route answers it (`identified`, used once, in `server.ts`).
 *
 * There are two answers today. On a person's own machine it is whoever started the server,
 * without a question (`started-by.ts`): the operating system guards their session, and there is no
 * PIN (docs/design/direction.md). On a network it is whoever holds the access token, sent as
 * `Authorization: Bearer <token>`, and that identity cannot act. Sign-in and roles come later and
 * are one more `Access`; nothing else in the server changes for them.
 *
 * The server is never given the token, only its SHA-256, and nothing here writes or logs either.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders } from "node:http";
import type { MiddlewareHandler } from "hono";
import { HttpError } from "../../ui/server/http.js";
import type { Acts } from "../act.js";
import type { AppEnv } from "./policy.js";

/**
 * Who sent a request. When the page acts, an event it causes names this as its actor
 * (`src/exec/actor.ts`, via `control-room`): `acts` says as what, a person or a delegate of one,
 * and the acting routes read it from here and from nowhere else. An identity without it cannot
 * act; sign-in will be one more `Access` that gives it.
 */
export interface Identity {
  name: string;
  acts?: Acts;
  /**
   * As whom a task is started from the page; absent for an identity that may start none.
   * Starting is no person's command alone (`ofs run`), so an agent that may answer no gate has
   * this.
   */
  starts?: Starter;
}

/** Who a task started from the page is recorded as started by. */
export interface Starter {
  kind: "person" | "agent";
  name: string;
  /** The runtime started the server for a task: no person asked for what is started there. */
  ofTask?: true;
}

/** Says who sent a request, from its headers alone; `undefined` when they do not say. */
export interface Access {
  identify(headers: IncomingHttpHeaders): Identity | undefined;
}

/**
 * Whoever is at this machine, unnamed. A server that listens on anything but loopback refuses to
 * start with it (`network.ts`). A server that is given no access says who started it instead
 * (`started-by.ts`), and that one may act.
 */
export const LOCAL_ACCESS: Access = { identify: () => ({ name: "local" }) };

/** The variable that holds the SHA-256 of the access token, as 64 hexadecimal characters. */
export const ACCESS_DIGEST = "OFS_ACCESS_TOKEN_SHA256";

const sha256 = (text: string) => createHash("sha256").update(text).digest();

/** A token as a header may carry it: visible ASCII, no space. */
const BEARER = /^Bearer ([\x21-\x7e]+)$/;

/**
 * Whoever sends the token whose SHA-256 is `digest`. The two digests are compared in constant
 * time; they are of one length whatever was sent.
 */
export function tokenAccess(digest: Buffer): Access {
  return {
    identify(headers) {
      const sent = BEARER.exec(headers.authorization ?? "")?.[1];
      if (sent === undefined) return undefined;
      return timingSafeEqual(sha256(sent), digest)
        ? { name: "access-token" }
        : undefined;
    },
  };
}

/**
 * The access the environment configures: `undefined` when the variable is unset or blank. A value
 * that is not a digest is an error, which never repeats the value: a token put there by mistake
 * must not reach a terminal or a log.
 */
export function configuredAccess(env: NodeJS.ProcessEnv): Access | undefined {
  const value = env[ACCESS_DIGEST]?.trim() ?? "";
  if (value === "") return undefined;
  if (!/^[\da-f]{64}$/i.test(value))
    throw new Error(
      `${ACCESS_DIGEST} must be the SHA-256 of the access token, as 64 hexadecimal characters (never the token itself)`,
    );
  const digest = Buffer.from(value, "hex");
  if (digest.equals(sha256("")))
    throw new Error(`${ACCESS_DIGEST} is the SHA-256 of an empty token`);
  return tokenAccess(digest);
}

/** 401 unless `access` says who sent the request; a route reads who it was from `identity`. */
export function identified(access: Access): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const identity = access.identify(c.env.incoming.headers);
    if (identity === undefined)
      throw new HttpError(
        401,
        "unauthorized: send this server's access token as Authorization: Bearer <token>",
        { "WWW-Authenticate": 'Bearer realm="ofs"' },
      );
    c.set("identity", identity);
    await next();
  };
}
