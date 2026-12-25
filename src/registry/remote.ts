/**
 * Repositories as the registry sees them: git remote URLs parsed into forge, owner and name,
 * checkout keys (`owner/name` or `forge:owner/name`), and matching against a factory's
 * `repositories`. Raw remote URLs are never printed: they can carry credentials.
 */
import type { RepoRef } from "../model/types.js";
import { CHECKOUT_KEY } from "./config.js";

export interface RemoteRepo {
  /** Lowercase host name, e.g. `github.com`. */
  host: string;
  /** The forge the host belongs to: `github`, `gitlab`, `bitbucket`, or the host itself. */
  forge: string;
  /** Owner; for nested groups (GitLab) every segment but the last, joined with `/`. */
  owner: string;
  name: string;
}

/** Host name -> forge name, for the forges known by name. */
const KNOWN_FORGES = new Map([
  ["github.com", "github"],
  ["ssh.github.com", "github"],
  ["gitlab.com", "gitlab"],
  ["bitbucket.org", "bitbucket"],
  ["codeberg.org", "codeberg"],
]);

function forgeForHost(host: string): string {
  const h = host.toLowerCase().replace(/^www\./, "");
  return KNOWN_FORGES.get(h) ?? h;
}

function fromPath(host: string, path: string): RemoteRepo | undefined {
  const segments = path
    .replace(/\/+$/, "")
    .replace(/\.git$/, "")
    .split("/")
    .filter((s) => s !== "");
  const name = segments.at(-1);
  if (segments.length < 2 || name === undefined) return undefined;
  const owner = segments.slice(0, -1).join("/");
  const h = host.toLowerCase().replace(/^www\./, "");
  if (h === "") return undefined;
  return { host: h, forge: forgeForHost(h), owner, name };
}

/**
 * Parses a git remote URL: `https://host/owner/name(.git)`, `ssh://git@host[:port]/owner/name.git`,
 * `git://host/owner/name`, and the scp form `git@host:owner/name.git`. Local paths and `file://`
 * URLs are not repositories of a forge: undefined.
 */
export function parseRemoteUrl(url: string): RemoteRepo | undefined {
  const text = url.trim();
  if (text === "") return undefined;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    let parsed: URL;
    try {
      parsed = new URL(text);
    } catch {
      return undefined;
    }
    if (
      !["http:", "https:", "ssh:", "git:", "git+ssh:", "ssh+git:"].includes(
        parsed.protocol,
      )
    )
      return undefined;
    return fromPath(parsed.hostname, decodeURIComponent(parsed.pathname));
  }
  // scp-like: [user@]host:path (no scheme; a single colon before the path; not a Windows drive).
  const scp = /^(?:[^@\s/]+@)?([^:\s/]+):(?!\/\/)(.+)$/.exec(text);
  const host = scp?.[1];
  const path = scp?.[2];
  if (host !== undefined && path !== undefined && !/^[A-Za-z]$/.test(host))
    return fromPath(host, path);
  return undefined;
}

/** `host/owner/name`: how a remote is shown to the user (never the raw URL). */
export function describeRemote(remote: RemoteRepo): string {
  return `${remote.host}/${remote.owner}/${remote.name}`;
}

export function repoLabel(repo: RepoRef): string {
  return `${repo.codeForge ? `${repo.codeForge}:` : ""}${repo.owner}/${repo.name}`;
}

const same = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase();

/** True when the remote is the repository: owner and name (case-insensitive) and, if declared, the forge. */
export function remoteMatches(repo: RepoRef, remote: RemoteRepo): boolean {
  if (!same(repo.owner, remote.owner) || !same(repo.name, remote.name))
    return false;
  if (repo.codeForge === undefined) return true;
  return (
    same(repo.codeForge, remote.forge) || same(repo.codeForge, remote.host)
  );
}

export interface CheckoutKey {
  forge?: string;
  owner: string;
  name: string;
}

export function parseCheckoutKey(key: string): CheckoutKey | undefined {
  const m = CHECKOUT_KEY.exec(key.trim());
  const owner = m?.[2];
  const name = m?.[3];
  if (owner === undefined || name === undefined) return undefined;
  const out: CheckoutKey = { owner, name };
  if (m?.[1] !== undefined) out.forge = m[1];
  return out;
}

export function formatCheckoutKey(key: CheckoutKey): string {
  return `${key.forge ? `${key.forge}:` : ""}${key.owner}/${key.name}`;
}

/** True when a checkout key names the repository (a key without forge names it on any forge). */
export function keyMatches(key: CheckoutKey, repo: RepoRef): boolean {
  if (!same(key.owner, repo.owner) || !same(key.name, repo.name)) return false;
  if (key.forge === undefined || repo.codeForge === undefined) return true;
  return same(key.forge, repo.codeForge);
}

/**
 * The checkout mapped for a repository: the `forge:owner/name` key first (when the repository
 * declares a forge), then `owner/name`.
 */
export function checkoutFor(
  checkouts: Record<string, string>,
  repo: RepoRef,
): string | undefined {
  let plain: string | undefined;
  let forged: string | undefined;
  for (const [raw, dir] of Object.entries(checkouts)) {
    const key = parseCheckoutKey(raw);
    if (!key || !keyMatches(key, repo)) continue;
    if (key.forge !== undefined && repo.codeForge !== undefined) return dir;
    if (key.forge === undefined) plain ??= dir;
    else forged ??= dir;
  }
  return plain ?? forged;
}

/** The checkout this machine maps for a repository the log names, when it maps one. */
export function mappedCheckout(
  checkouts: Record<string, string>,
  repo: { readonly repository: string },
): string | undefined {
  const key = parseCheckoutKey(repo.repository);
  if (key === undefined) return undefined;
  const ref: RepoRef = { owner: key.owner, name: key.name };
  if (key.forge !== undefined) ref.codeForge = key.forge;
  return checkoutFor(checkouts, ref);
}
