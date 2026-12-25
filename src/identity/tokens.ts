/**
 * What a named identity means when a step acts as it: the token of that name, and the two
 * variables the one `gh` process of that step is given for it (docs/delivery.md).
 *
 * A token lives in this process's memory only — per identity, repository and permissions, until
 * shortly before the expiry the forge gave — and is never written to disk, to the state store, to
 * an event or to a log. Every text of a `gh` run made with one is scrubbed of it before it can
 * reach either (`withoutCredentials`).
 */
import { readFileSync } from "node:fs";
import { isAbsolute } from "node:path";
import { programPath, runProgram } from "../deliver/programs.js";
import {
  DEFAULT_IDENTITY,
  GITHUB_HOST,
  IDENTITY_COMMAND_TIMEOUT_MS,
  type IdentityMap,
  type IdentitySource,
  type TokenPermissions,
} from "./config.js";
import {
  forgeFetch,
  installationTokenBody,
  installationTokenUrl,
  parseInstallationToken,
  type ForgeFetch,
} from "./forge.js";
import { appJwt, privateKeyOf } from "./jwt.js";
import { keyFileProblem, type KeyFilePlaces } from "./key-file.js";

/** How long before the expiry the forge gave a cached token is dropped. */
const TOKEN_MARGIN_MS = 60_000;

/** The answers of a forge that stay the same. A 403 is not one: it may be a rate limit. */
const REFUSED: readonly number[] = [400, 401, 404, 422];

/**
 * Why a step cannot act as the identity it names. `unknown`: this machine declares no such name.
 * `failed`: the name is declared and its source did not answer.
 */
export class IdentityError extends Error {
  readonly kind: "unknown" | "failed";
  /** Asking again cannot change it: something on this machine or at the forge has to be mended. */
  readonly lasts: boolean;

  constructor(kind: "unknown" | "failed", message: string, lasts = false) {
    super(message);
    this.kind = kind;
    this.lasts = lasts;
  }
}

/** An identity this machine declares (or the reserved `default`), with where its token comes from. */
export interface NamedIdentity {
  name: string;
  source: IdentitySource;
}

/** What one step acts on: the token is limited to exactly this. */
export interface IdentityScope {
  /** The name of the one repository the step acts on, as the forge names it. */
  repository: string;
  /** Host of the remote; absent when it is `github.com` or the remote is no forge URL. */
  host?: string | undefined;
  /** The permissions the step names. */
  permissions: TokenPermissions;
}

/** An identity a step acts as: what its `gh` process is given, and what to scrub from any text. */
export interface ActingIdentity {
  name: string;
  /** On top of the cleaned environment of a command the runtime runs, and nothing else. */
  env: NodeJS.ProcessEnv;
  /** The token and the JSON Web Token: removed from every text that could reach a log. */
  secrets: string[];
}

export interface IdentitiesOptions {
  /** `identities` of the machine config. */
  declared?: IdentityMap | undefined;
  /** The machine config's file: named in the error of an identity it does not declare. */
  configFile: string;
  /** The runtime's own environment: an `env` source reads a variable of it. */
  env: NodeJS.ProcessEnv;
  /** Where a key file may not be. */
  places: KeyFilePlaces;
  /** The one request an App source makes. Default the global fetch; tests inject their own. */
  forge?: ForgeFetch | undefined;
  /** Clock in ms, for the cache's expiry. Default `Date.now`; tests pass their own. */
  now?: (() => number) | undefined;
}

/** A token held in memory, with the moment it stops being used. */
interface CachedToken {
  token: string;
  expiresAtMs: number;
}

/** The variables the `gh` process of a step gets for its identity, and nothing else. */
function ghEnv(token: string, host: string | undefined): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { GH_TOKEN: token };
  if (host !== undefined && host !== GITHUB_HOST) env["GH_HOST"] = host;
  return env;
}

/** The permissions as one word, so a token asked for fewer is never read from the cache. */
function permissionsKey(permissions: TokenPermissions): string {
  return Object.entries(permissions)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, level]) => `${name}=${level}`)
    .join(",");
}

/**
 * The identities of this machine, and the tokens of the steps that name them. One per runtime: the
 * cache is its own, and nothing of it is shared with another process.
 */
export class Identities {
  private readonly options: IdentitiesOptions;
  private readonly cache = new Map<string, CachedToken>();

  constructor(options: IdentitiesOptions) {
    this.options = options;
  }

  /** The names this machine declares, sorted. */
  names(): string[] {
    return Object.keys(this.options.declared ?? {}).toSorted((a, b) =>
      a.localeCompare(b),
    );
  }

  /**
   * The identity of a name, or an `unknown` error naming the file to declare it in. A step that
   * names none, and the reserved name `default`, both mean this machine's own `gh` sign-in.
   */
  named(name: string | undefined): NamedIdentity {
    if (name === undefined || name === DEFAULT_IDENTITY)
      return { name: DEFAULT_IDENTITY, source: { source: "gh" } };
    const source = (this.options.declared ?? {})[name];
    if (source === undefined) {
      throw new IdentityError(
        "unknown",
        `this machine declares no identity named ${name}; add it under identities in ${this.options.configFile} (docs/config.md), or name one it declares${this.names().length > 0 ? `: ${this.names().join(", ")}` : ""}`,
      );
    }
    return { name, source };
  }

  /**
   * The identity a step acts as. Throws `IdentityError` when the name is not declared or its
   * source does not answer; the message names the identity and never a token or a key.
   */
  async acting(
    name: string | undefined,
    scope: IdentityScope,
  ): Promise<ActingIdentity> {
    const named = this.named(name);
    if (named.source.source === "gh")
      return { name: named.name, env: {}, secrets: [] };
    const got = await this.token(named, named.source, scope);
    return {
      name: named.name,
      env: ghEnv(got.token, scope.host),
      secrets: got.secrets,
    };
  }

  /**
   * Why the key file of an App identity cannot be used, or undefined when it can: where it is,
   * that it can be read, and that it parses as a private key. Nothing of its contents is kept.
   */
  keyProblem(source: IdentitySource): string | undefined {
    if (source.source !== "app") return undefined;
    const place = keyFileProblem(source.keyFile, this.options.places);
    if (place !== undefined) return place;
    try {
      privateKeyOf(readFileSync(source.keyFile, "utf8"));
    } catch {
      // Not the path either: this reason reaches the log through a failed attempt.
      return "the key file does not parse as a private key";
    }
    return undefined;
  }

  /** The token of one identity for one scope: from the cache while it lasts, else from its source. */
  private async token(
    named: NamedIdentity,
    source: Exclude<IdentitySource, { source: "gh" }>,
    scope: IdentityScope,
  ): Promise<{ token: string; secrets: string[] }> {
    if (source.source === "env") {
      const token = this.fromEnv(named.name, source.name);
      return { token, secrets: [token] };
    }
    if (source.source === "command") {
      const token = await this.fromCommand(named.name, source.run);
      return { token, secrets: [token] };
    }
    const key = [
      named.name,
      scope.host ?? GITHUB_HOST,
      scope.repository,
      permissionsKey(scope.permissions),
    ].join("\u0000");
    const held = this.cache.get(key);
    const now = (this.options.now ?? Date.now)();
    if (held !== undefined && held.expiresAtMs - TOKEN_MARGIN_MS > now)
      return { token: held.token, secrets: [held.token] };
    const got = await this.fromApp(named.name, source, scope, now);
    this.cache.set(key, { token: got.token, expiresAtMs: got.expiresAtMs });
    return { token: got.token, secrets: got.secrets };
  }

  /** The token of an `env` source: that variable of the runtime's own environment. */
  private fromEnv(name: string, variable: string): string {
    const value = (this.options.env[variable] ?? "").trim();
    if (value === "") {
      throw new IdentityError(
        "failed",
        `identity ${name} reads its token from the environment variable ${variable}, and the runtime's environment does not have it (or it is empty)`,
        true,
      );
    }
    return value;
  }

  /** The token of a `command` source: the program's trimmed standard output. Never its output on failure. */
  private async fromCommand(
    name: string,
    run: readonly string[],
  ): Promise<string> {
    const [program = "", ...args] = run;
    const file = isAbsolute(program)
      ? program
      : programPath(program, this.options.env);
    if (file === undefined) {
      throw new IdentityError(
        "failed",
        `identity ${name} reads its token from the program ${program}, which is not on the PATH of this runtime`,
        true,
      );
    }
    const result = await runProgram(file, args, {
      cwd: this.options.places.home,
      env: this.options.env,
      timeoutMs: IDENTITY_COMMAND_TIMEOUT_MS,
    });
    const token = result.stdout.trim();
    if (result.code !== 0) {
      throw new IdentityError(
        "failed",
        `identity ${name}: the program ${program} that prints its token ended with ${result.code === null ? "no exit code" : `exit code ${result.code}`} (its output is not reported, because it may hold the token)`,
      );
    }
    if (token === "") {
      throw new IdentityError(
        "failed",
        `identity ${name}: the program ${program} that prints its token printed nothing`,
      );
    }
    return token;
  }

  /** The installation token of an `app` source: the key signs one JSON Web Token, which asks for it. */
  private async fromApp(
    name: string,
    source: Extract<IdentitySource, { source: "app" }>,
    scope: IdentityScope,
    nowMs: number,
  ): Promise<{ token: string; expiresAtMs: number; secrets: string[] }> {
    const problem = this.keyProblem(source);
    if (problem !== undefined)
      throw new IdentityError("failed", `identity ${name}: ${problem}`, true);
    const jwt = appJwt({
      appId: source.appId,
      key: privateKeyOf(readFileSync(source.keyFile, "utf8")),
      nowMs,
    });
    const answer = await (this.options.forge ?? forgeFetch)({
      url: installationTokenUrl(scope.host, source.installationId),
      token: jwt,
      body: installationTokenBody({
        repository: scope.repository,
        permissions: scope.permissions,
      }),
    }).catch((error: unknown) => {
      throw new IdentityError(
        "failed",
        `identity ${name}: the request for an installation token could not be made (${error instanceof Error ? error.message : String(error)})`,
      );
    });
    const got =
      answer.status >= 200 && answer.status < 300
        ? parseInstallationToken(answer.body)
        : undefined;
    if (got === undefined) {
      throw new IdentityError(
        "failed",
        `identity ${name}: the forge answered ${answer.status} to the request for an installation token of app ${source.appId} on installation ${source.installationId} for ${scope.repository} (the answer itself is not reported, because it may hold the token)`,
        REFUSED.includes(answer.status),
      );
    }
    return { ...got, secrets: [got.token, jwt] };
  }
}
