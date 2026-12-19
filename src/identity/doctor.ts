/**
 * `ofs doctor`'s check of the identities a factory uses: whether this machine declares each one,
 * and whether its source answers. It prints the name, the kind of source and `ok` or the reason —
 * never a token, never anything of the key file (docs/cli.md).
 *
 * The App check makes **one** request to the forge, for an installation token of the factory's
 * repository. `ofs doctor --offline` is the run that reaches nothing outside this machine: it
 * checks the key file and does not make that request, and it does not run the program of a
 * `command` source either, because a program this machine declared to produce a token may well
 * fetch one (decision 328). What it still answers is local and is the part that fails most
 * often: whether this machine declares the name at all.
 */
import { DEFAULT_IDENTITY } from "./config.js";
import type { Identities, IdentityScope } from "./tokens.js";

/** One line of `ofs doctor` for one identity. */
export interface IdentityCheck {
  status: "ok" | "fail";
  /** The identity's name, as the factory and the machine config name it. */
  name: string;
  /** The kind of source, then `ok` or the reason. Never a token. */
  detail: string;
}

/** What each source is called in a check's line. */
function kindOf(identities: Identities, name: string): string {
  try {
    return `source ${identities.named(name).source.source}`;
  } catch {
    return "not declared";
  }
}

/** The line of a check `--offline` did not run, with what it would have done. */
function notOffline(kind: string, name: string, what: string): IdentityCheck {
  return { status: "ok", name, detail: `${kind}: ${what} (--offline)` };
}

/** The check of one identity: its source answers, or the reason it does not. */
async function checkIdentity(input: {
  identities: Identities;
  name: string;
  scope: IdentityScope | undefined;
  /** Reach nothing outside this machine (`--offline`). */
  offline: boolean;
}): Promise<IdentityCheck> {
  const { identities, name, scope, offline } = input;
  const kind = kindOf(identities, name);
  try {
    const named = identities.named(name);
    if (named.source.source === "gh") {
      return offline
        ? notOffline(kind, name, "this machine's own gh sign-in is not checked")
        : {
            status: "ok",
            name,
            detail: `${kind}: this machine's own gh sign-in, checked above`,
          };
    }
    if (named.source.source === "command" && offline) {
      return notOffline(
        kind,
        name,
        "the program that prints the token was not run",
      );
    }
    if (named.source.source === "app" && (offline || scope === undefined)) {
      const problem = identities.keyProblem(named.source);
      if (problem !== undefined)
        return { status: "fail", name, detail: `${kind}: ${problem}` };
      const why = offline
        ? "--offline"
        : "the factory names no repository to limit a token to";
      return {
        status: "ok",
        name,
        detail: `${kind}: the key file is readable and parses as a private key; the installation token was not asked for (${why})`,
      };
    }
    if (scope === undefined) {
      return {
        status: "ok",
        name,
        detail: `${kind}: declared; its token was not asked for (the factory names no repository)`,
      };
    }
    await identities.acting(name, scope);
    return { status: "ok", name, detail: `${kind}: ok` };
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    return { status: "fail", name, detail: `${kind}: ${why}` };
  }
}

/**
 * One check for each identity the factory uses, in name order. The reserved `default` is not one
 * of them: this machine's own `gh` sign-in is the delivery check's own line.
 */
export async function checkIdentities(input: {
  identities: Identities;
  used: readonly string[];
  /** What a delivery of this factory would ask a token for; absent when it cannot be told. */
  scope: IdentityScope | undefined;
  offline: boolean;
}): Promise<IdentityCheck[]> {
  const out: IdentityCheck[] = [];
  for (const name of input.used.filter((n) => n !== DEFAULT_IDENTITY)) {
    out.push(
      await checkIdentity({
        identities: input.identities,
        name,
        scope: input.scope,
        offline: input.offline,
      }),
    );
  }
  return out;
}
