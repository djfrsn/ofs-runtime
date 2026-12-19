/**
 * The JSON Web Token a GitHub App identity proves itself with: RS256, signed with `node:crypto`
 * and the App's key, and good for ten minutes at most (what the forge allows). It is the only
 * thing the key is read for, it goes into one request, and it is scrubbed out of every text that
 * could reach an event or a log (docs/delivery.md).
 */
import { createPrivateKey, createSign, type KeyObject } from "node:crypto";

/** Seconds one JSON Web Token covers. The forge refuses more than ten minutes. */
const JWT_SECONDS = 600;

/** Seconds the token is issued in the past, so a small clock difference does not reject it. */
const JWT_BACKDATED_SECONDS = 60;

function base64url(value: Buffer | string): string {
  return Buffer.from(value).toString("base64url");
}

/** Reads a PEM private key. Throws when the text is not one. */
export function privateKeyOf(pem: string): KeyObject {
  return createPrivateKey(pem);
}

/** The App's JSON Web Token: `{ alg: RS256, typ: JWT }` over `iat`, `exp` and the App's id. */
export function appJwt(input: {
  appId: number;
  key: KeyObject;
  nowMs: number;
}): string {
  const issued = Math.floor(input.nowMs / 1000) - JWT_BACKDATED_SECONDS;
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claims = base64url(
    JSON.stringify({
      iat: issued,
      exp: issued + JWT_SECONDS,
      iss: String(input.appId),
    }),
  );
  const signed = `${header}.${claims}`;
  const signature = createSign("RSA-SHA256").update(signed).sign(input.key);
  return `${signed}.${base64url(signature)}`;
}
