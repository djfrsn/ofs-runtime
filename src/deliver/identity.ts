/**
 * The identity a delivery's `gh` commands act as (`x-ofs.deliver.as`, docs/delivery.md).
 *
 * The name is checked before anything is pushed, and the token is asked for after the delivery
 * knows which repository it acts on, so an App token is limited to that one repository and to the
 * two permissions a delivery needs. `git` never sees any of it: the push is git's and keeps the
 * machine's own git credentials, so the one `git` of a delivery that names an identity runs
 * without the variables that identity could speak through (`gitEnvironment`, decision 330).
 */
import { DEFAULT_IDENTITY, type TokenPermissions } from "../identity/config.js";
import {
  IdentityError,
  type ActingIdentity,
  type Identities,
  type IdentityScope,
} from "../identity/tokens.js";
import { parseCheckoutKey } from "../registry/remote.js";
import type { DeliverProblem, DeliveryTarget, Step } from "./target.js";

/** The variables the runtime sets for the `gh` of a step that acts as a named identity. */
const GH_IDENTITY_VARIABLES = ["GH_TOKEN", "GH_HOST"];

/**
 * What a delivery asks an App identity for: the pull requests it opens and edits, and the
 * contents it reads to build the description. Nothing else.
 */
export const DELIVER_PERMISSIONS: TokenPermissions = {
  pull_requests: "write",
  contents: "read",
};

/** The identity that does nothing to the environment: `gh` with its own sign-in, as ever. */
const OWN_SIGN_IN: ActingIdentity = {
  name: DEFAULT_IDENTITY,
  env: {},
  secrets: [],
};

/** An identity error as a delivery's problem: the cause says whether the name or its source failed. */
function identityProblem(error: unknown): DeliverProblem {
  if (error instanceof IdentityError) {
    return {
      cause: error.kind === "unknown" ? "unknown-identity" : "identity-failed",
      reason: error.message,
      lasts: error.lasts,
    };
  }
  throw error;
}

/**
 * Why the stage cannot act as the identity it names, or undefined when it can. Asked first,
 * before the target is read and long before anything is pushed, so a factory that names an
 * identity this machine does not declare fails the attempt with the name and the file to declare
 * it in.
 */
export function unknownIdentity(input: {
  as?: string | undefined;
  identities?: Identities | undefined;
}): DeliverProblem | undefined {
  if (input.as === undefined || input.as === DEFAULT_IDENTITY) return undefined;
  if (input.identities === undefined) {
    return {
      cause: "unknown-identity",
      reason: `it names the identity ${input.as}, and this runtime was built without this machine's identities`,
    };
  }
  try {
    input.identities.named(input.as);
    return undefined;
  } catch (error) {
    return identityProblem(error);
  }
}

/** The source this machine declares for a name, or undefined when it declares none. */
function sourceOf(
  identities: Identities | undefined,
  name: string,
): ReturnType<Identities["named"]>["source"] | undefined {
  try {
    return identities?.named(name).source;
  } catch {
    // A name this machine does not declare: `unknownIdentity` has already failed the attempt.
    return undefined;
  }
}

/**
 * The environment the `git` of this delivery runs with: the cleaned environment of a command the
 * runtime runs, and, when the stage names an identity, without every variable that identity could
 * reach `git` through — `GH_TOKEN` and `GH_HOST`, which the runtime sets for that step's `gh`, and
 * the variable an `env` source reads its token from, whatever the machine named it. All of them
 * are known from the name alone, so the one `git` runner of the delivery, the reads of the remote
 * included, never holds any of them (decision 330).
 *
 * Nothing else changes: the push keeps the machine's own git credentials (`HOME`, a credential
 * helper, an SSH agent) exactly as a delivery that names no identity has them.
 */
export function gitEnvironment(input: {
  env: NodeJS.ProcessEnv;
  as?: string | undefined;
  identities?: Identities | undefined;
}): NodeJS.ProcessEnv {
  const { env, as } = input;
  if (as === undefined || as === DEFAULT_IDENTITY) return env;
  const source = sourceOf(input.identities, as);
  const taken = new Set(
    [
      ...GH_IDENTITY_VARIABLES,
      ...(source?.source === "env" ? [source.name] : []),
    ].map((name) => name.toUpperCase()),
  );
  const out: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env))
    if (!taken.has(name.toUpperCase())) out[name] = value;
  return out;
}

/** The repository an App token is limited to: the name the task's log holds, without its owner. */
function repositoryName(target: DeliveryTarget): string | undefined {
  return parseCheckoutKey(target.repository)?.name;
}

/**
 * The identity the `gh` commands of this delivery run as: the token of the name the stage gave,
 * for this one repository and these permissions. A name of `default`, or none, sets nothing.
 */
export async function actingIdentity(input: {
  as?: string | undefined;
  identities?: Identities | undefined;
  target: DeliveryTarget;
}): Promise<Step<ActingIdentity>> {
  const { as, identities, target } = input;
  if (as === undefined || as === DEFAULT_IDENTITY || identities === undefined)
    return OWN_SIGN_IN;
  const repository = repositoryName(target);
  if (repository === undefined) {
    return {
      problem: {
        cause: "identity-failed",
        reason: `the identity ${as} cannot be used: the task's log names its repository as ${target.repository}, and the runtime cannot tell which repository a token would be limited to`,
      },
    };
  }
  const scope: IdentityScope = {
    repository,
    permissions: DELIVER_PERMISSIONS,
  };
  if (target.host !== undefined) scope.host = target.host;
  try {
    return await identities.acting(as, scope);
  } catch (error) {
    return { problem: identityProblem(error) };
  }
}
