/**
 * The one request an App identity makes: an installation access token, limited to the one
 * repository the step acts on and to the permissions the step names.
 *
 * It goes through one injectable function, so every test of this runtime runs without the
 * network and no test ever reaches a forge (docs/delivery.md).
 */
import { z } from "zod";
import { GITHUB_HOST, type TokenPermissions } from "./config.js";

/** The request, as the injectable function receives it. */
interface ForgeRequest {
  url: string;
  /** The App's JSON Web Token, sent as a bearer token. Never logged. */
  token: string;
  body: string;
}

/** What the forge answered: the status and the body as text, parsed by the caller. */
interface ForgeAnswer {
  status: number;
  body: string;
}

/** How the runtime asks a forge for an installation token. Tests inject their own. */
export type ForgeFetch = (request: ForgeRequest) => Promise<ForgeAnswer>;

/** The API of a host: `github.com` is the public one, another host is a GitHub Enterprise Server. */
function apiBase(host: string | undefined): string {
  return host === undefined || host === GITHUB_HOST
    ? "https://api.github.com"
    : `https://${host}/api/v3`;
}

/** The address an installation token is asked for. */
export function installationTokenUrl(
  host: string | undefined,
  installationId: number,
): string {
  return `${apiBase(host)}/app/installations/${installationId}/access_tokens`;
}

/** The body of that request: one repository, and the permissions the step names. */
export function installationTokenBody(input: {
  repository: string;
  permissions: TokenPermissions;
}): string {
  return JSON.stringify({
    repositories: [input.repository],
    permissions: input.permissions,
  });
}

/** What the forge answers with: the token and when it expires. Anything else is ignored. */
const AccessToken = z.looseObject({
  token: z.string().min(1),
  expires_at: z.string().min(1),
});

/** The installation token of an answer, or undefined when the answer does not hold one. */
export function parseInstallationToken(
  body: string,
): { token: string; expiresAtMs: number } | undefined {
  let value: unknown;
  try {
    value = JSON.parse(body);
  } catch {
    return undefined;
  }
  const parsed = AccessToken.safeParse(value);
  if (!parsed.success) return undefined;
  const expiresAtMs = Date.parse(parsed.data.expires_at);
  if (Number.isNaN(expiresAtMs)) return undefined;
  return { token: parsed.data.token, expiresAtMs };
}

/** The default transport: one POST through the global fetch. */
export const forgeFetch: ForgeFetch = async (request) => {
  const answer = await fetch(request.url, {
    method: "POST",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${request.token}`,
      "content-type": "application/json",
      "user-agent": "ofs-runtime",
      "x-github-api-version": "2022-11-28",
    },
    body: request.body,
  });
  return { status: answer.status, body: await answer.text() };
};
