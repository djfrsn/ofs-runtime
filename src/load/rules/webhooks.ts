/**
 * §5.6: "`deliveryIdHeader`, if present, MUST be a valid HTTP header name and MUST NOT
 * name a credential-bearing header (such as `Authorization` or `Cookie`)."
 */
import type { Diagnostic, JsonObject } from "../../model/types.js";
import { diag } from "../codes.js";
import { isString } from "../json.js";

/** RFC 9110 field-name: a token. */
const HEADER_TOKEN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

/** Headers that carry credentials by definition or by wide convention (an error). */
const CREDENTIAL_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "www-authenticate",
  "proxy-authenticate",
  "x-api-key",
  "api-key",
  "x-auth-token",
  "x-access-token",
]);

/** Names that look like they carry a secret (a warning: the spec names only examples). */
const CREDENTIAL_PATTERN =
  /(^|[-_])(api-?key|token|secret|password|passwd|credential|auth|signature)([-_]|$)/i;

export function checkWebhook(webhook: JsonObject, file: string): Diagnostic[] {
  const header = webhook["deliveryIdHeader"];
  if (!isString(header)) return [];
  const at = { file, pointer: "/deliveryIdHeader" };
  if (!HEADER_TOKEN.test(header)) {
    return [
      diag(
        "webhooks/invalid-header-name",
        `${JSON.stringify(header)} is not a valid HTTP header name`,
        at,
      ),
    ];
  }
  if (CREDENTIAL_HEADERS.has(header.toLowerCase())) {
    return [
      diag(
        "webhooks/credential-header",
        `${JSON.stringify(header)} carries credentials and cannot be the delivery id header`,
        at,
      ),
    ];
  }
  if (CREDENTIAL_PATTERN.test(header)) {
    return [
      diag(
        "webhooks/credential-header",
        `${JSON.stringify(header)} looks like a credential-bearing header; use a header that carries only the delivery id`,
        at,
        "warning",
      ),
    ];
  }
  return [];
}
